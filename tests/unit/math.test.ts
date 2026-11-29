/**
 * Unit tests for the Token Bucket math utilities.
 *
 * These tests are completely pure:
 *   - No network I/O
 *   - No file system
 *   - No mocks required
 *   - Deterministic (time is injected, never read from Date.now())
 *
 * We test the math layer in isolation so we know:
 *   - If algorithm tests fail, the bug is in token-bucket.ts
 *   - If math tests fail, the bug is in math.ts
 */

import { describe, it, expect } from "vitest";
import {
  computeAccruedTokens,
  applyRefill,
  tryConsume,
  computeRetryAfterMs,
  computeFullAt,
  createInitialState,
  validateConfig,
} from "@/lib/rate-limit/utils/math";
import { BucketKey, TimestampMs, type BucketState } from "@/lib/rate-limit/types";
import { InvalidConfiguration } from "@/lib/rate-limit/errors";

// ─────────────────────────────────────────────────────────────────────────────
// § Test fixtures
// ─────────────────────────────────────────────────────────────────────────────

const T0 = TimestampMs.from(1_000_000); // arbitrary start time

const fullBucket: BucketState = {
  tokens: 10,
  capacity: 10,
  refillRate: 2, // 2 tokens/sec
  lastRefillAt: T0,
};

const halfBucket: BucketState = {
  ...fullBucket,
  tokens: 5,
};

const emptyBucket: BucketState = {
  ...fullBucket,
  tokens: 0,
};

// ─────────────────────────────────────────────────────────────────────────────
// § computeAccruedTokens
// ─────────────────────────────────────────────────────────────────────────────

describe("computeAccruedTokens", () => {
  it("returns 0 when no time has passed", () => {
    expect(computeAccruedTokens(T0, T0, 2)).toBe(0);
  });

  it("computes correct accrual for whole seconds", () => {
    const t1 = TimestampMs.from(T0 + 3_000); // 3 seconds later
    expect(computeAccruedTokens(t1, T0, 2)).toBe(6); // 3 * 2
  });

  it("computes correct accrual for fractional seconds", () => {
    const t1 = TimestampMs.from(T0 + 2_500); // 2.5 seconds later
    expect(computeAccruedTokens(t1, T0, 2)).toBe(5); // 2.5 * 2 = 5 (exact in IEEE-754)
  });

  it("returns 0 when clock goes backward (NTP adjustment)", () => {
    const tBefore = TimestampMs.from(T0 - 500); // 500ms in the past!
    expect(computeAccruedTokens(tBefore, T0, 2)).toBe(0); // guard: max(0, elapsed)
  });

  it("handles fractional refill rate", () => {
    const t1 = TimestampMs.from(T0 + 3_000); // 3 seconds
    // 3 * 0.5 = 1.5 tokens
    expect(computeAccruedTokens(t1, T0, 0.5)).toBeCloseTo(1.5);
  });

  it("handles very slow refill rate (1 token per hour)", () => {
    const oneHourMs = 60 * 60 * 1000;
    const t1 = TimestampMs.from(T0 + oneHourMs);
    const ratePerSec = 1 / 3600;
    expect(computeAccruedTokens(t1, T0, ratePerSec)).toBeCloseTo(1, 5);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § applyRefill
// ─────────────────────────────────────────────────────────────────────────────

describe("applyRefill", () => {
  it("does not change tokens when no time has elapsed", () => {
    const result = applyRefill(fullBucket, T0);
    expect(result.tokens).toBe(10);
    expect(result.lastRefillAt).toBe(T0);
  });

  it("adds tokens proportional to elapsed time", () => {
    const t1 = TimestampMs.from(T0 + 1_000); // 1 second
    const result = applyRefill(halfBucket, t1); // 5 tokens + (1*2) = 7
    expect(result.tokens).toBe(7);
  });

  it("does not exceed capacity", () => {
    const t1 = TimestampMs.from(T0 + 10_000); // 10 seconds = 20 tokens accrued
    const result = applyRefill(halfBucket, t1); // 5 + 20 = 25, capped at 10
    expect(result.tokens).toBe(10); // clamped to capacity
  });

  it("updates lastRefillAt to now", () => {
    const t1 = TimestampMs.from(T0 + 500);
    const result = applyRefill(fullBucket, t1);
    expect(result.lastRefillAt).toBe(t1);
  });

  it("does NOT mutate the original state (immutability)", () => {
    const t1 = TimestampMs.from(T0 + 2_000);
    applyRefill(halfBucket, t1);
    expect(halfBucket.tokens).toBe(5); // unchanged
    expect(halfBucket.lastRefillAt).toBe(T0); // unchanged
  });

  it("recovers empty bucket partially after some time", () => {
    const t1 = TimestampMs.from(T0 + 500); // 0.5 seconds = 1 token
    const result = applyRefill(emptyBucket, t1);
    expect(result.tokens).toBeCloseTo(1, 5);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § tryConsume
// ─────────────────────────────────────────────────────────────────────────────

describe("tryConsume", () => {
  it("allows consumption when tokens are sufficient", () => {
    const result = tryConsume(fullBucket, 3);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.newState.tokens).toBe(7);
      expect(result.tokensConsumed).toBe(3);
    }
  });

  it("allows consuming all tokens (bucket goes to exactly 0)", () => {
    const result = tryConsume(fullBucket, 10);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.newState.tokens).toBe(0);
    }
  });

  it("rejects when tokens are insufficient", () => {
    const result = tryConsume(emptyBucket, 1);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.retryAfterMs).toBeGreaterThan(0);
    }
  });

  it("computes correct retryAfterMs when rejected", () => {
    // deficit = 3 - 1 = 2 tokens needed, refillRate = 2/sec → 1 second
    const result = tryConsume({ ...halfBucket, tokens: 1 }, 3);
    expect(result.success).toBe(false);
    if (!result.success) {
      // 2 tokens deficit at 2 tokens/sec = ceil(1000ms) = 1000ms
      expect(result.retryAfterMs).toBe(1000);
    }
  });

  it("does NOT mutate the state on rejection", () => {
    tryConsume(emptyBucket, 1);
    expect(emptyBucket.tokens).toBe(0);
  });

  it("allows fractional token consumption", () => {
    const state: BucketState = { ...fullBucket, tokens: 2.5 };
    const result = tryConsume(state, 2.5);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.newState.tokens).toBeCloseTo(0, 10);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § computeRetryAfterMs
// ─────────────────────────────────────────────────────────────────────────────

describe("computeRetryAfterMs", () => {
  it("computes correct wait for whole-number deficit", () => {
    // 4 tokens at 2/sec = 2 seconds = 2000ms
    expect(computeRetryAfterMs(4, 2)).toBe(2000);
  });

  it("rounds UP fractional wait times", () => {
    // 1 token at 3/sec = 0.333... sec = 333.33...ms → ceil = 334ms
    expect(computeRetryAfterMs(1, 3)).toBe(334);
  });

  it("returns MAX_SAFE_INTEGER for zero refill rate", () => {
    expect(computeRetryAfterMs(5, 0)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it("returns 1ms minimum for very fast refill", () => {
    // 0.001 tokens at 1000/sec = 0.000001 sec = 0.001ms → ceil = 1ms
    expect(computeRetryAfterMs(0.001, 1000)).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § computeFullAt
// ─────────────────────────────────────────────────────────────────────────────

describe("computeFullAt", () => {
  it("returns now when bucket is already full", () => {
    expect(computeFullAt(fullBucket, T0)).toBe(T0);
  });

  it("computes correct future timestamp for partial bucket", () => {
    // 5 tokens deficit, 2 tokens/sec → 2.5 sec → 2500ms
    const fullAt = computeFullAt(halfBucket, T0);
    expect(fullAt).toBe(T0 + 2500);
  });

  it("computes correct future timestamp for empty bucket", () => {
    // 10 tokens deficit, 2 tokens/sec → 5 sec → 5000ms
    const fullAt = computeFullAt(emptyBucket, T0);
    expect(fullAt).toBe(T0 + 5000);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § createInitialState
// ─────────────────────────────────────────────────────────────────────────────

describe("createInitialState", () => {
  it("creates a full bucket by default", () => {
    const state = createInitialState({ capacity: 10, refillRate: 2 }, T0);
    expect(state.tokens).toBe(10);
    expect(state.capacity).toBe(10);
    expect(state.refillRate).toBe(2);
    expect(state.lastRefillAt).toBe(T0);
  });

  it("respects initialTokens override", () => {
    const state = createInitialState(
      { capacity: 10, refillRate: 2, initialTokens: 3 },
      T0,
    );
    expect(state.tokens).toBe(3);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § Input validation & key safety
// ─────────────────────────────────────────────────────────────────────────────

describe("validation & key safety", () => {
  it("rejects non-positive or non-finite tokensRequested in tryConsume", () => {
    expect(() => tryConsume(fullBucket, 0)).toThrow(InvalidConfiguration);
    expect(() => tryConsume(fullBucket, -2)).toThrow(InvalidConfiguration);
    expect(() => tryConsume(fullBucket, Number.NaN)).toThrow(InvalidConfiguration);
    expect(() => tryConsume(fullBucket, Number.POSITIVE_INFINITY)).toThrow(InvalidConfiguration);
  });

  it("rejects NaN and Infinity in validateConfig", () => {
    expect(() => validateConfig({ capacity: Number.NaN, refillRate: 1 })).toThrow(InvalidConfiguration);
    expect(() => validateConfig({ capacity: Number.POSITIVE_INFINITY, refillRate: 1 })).toThrow(InvalidConfiguration);
    expect(() => validateConfig({ capacity: 10, refillRate: Number.NaN })).toThrow(InvalidConfiguration);
    expect(() => validateConfig({ capacity: 10, refillRate: 1, initialTokens: Number.NaN })).toThrow(InvalidConfiguration);
  });

  it("prevents BucketKey.compose collisions with colons in userId", () => {
    const k1 = BucketKey.compose("alice:login", "demo");
    const k2 = BucketKey.compose("alice", "login:demo");
    expect(k1).not.toBe(k2);
  });
});
