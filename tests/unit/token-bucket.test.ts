/**
 * Integration tests for TokenBucket + MemoryStorage.
 *
 * These tests exercise the full algorithm lifecycle:
 *   - Bucket creation
 *   - Token consumption
 *   - Lazy refill
 *   - Rate limit rejection
 *   - Reset
 *   - Peek (read-only)
 *
 * We inject controlled timestamps so tests are deterministic.
 * No mocking framework needed — we control time through the API.
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { TokenBucket } from "@/lib/rate-limit/algorithms/token-bucket";
import { MemoryStorage } from "@/lib/rate-limit/storage/memory-storage";
import { BucketKey, TimestampMs, type BucketConfig } from "@/lib/rate-limit/types";

// ─────────────────────────────────────────────────────────────────────────────
// § Fixtures
// ─────────────────────────────────────────────────────────────────────────────

const config: BucketConfig = {
  capacity: 10,
  refillRate: 2, // 2 tokens/sec
};

const key = BucketKey.compose("alice", "test");
const T0 = TimestampMs.from(1_000_000);

// ─────────────────────────────────────────────────────────────────────────────
// § Setup / Teardown
// ─────────────────────────────────────────────────────────────────────────────

let storage: MemoryStorage;
let bucket: TokenBucket;

beforeEach(() => {
  storage = new MemoryStorage({ evictionIntervalMs: 0 }); // disable timer in tests
  bucket = new TokenBucket(storage);
});

afterEach(() => {
  storage.destroy();
});

// ─────────────────────────────────────────────────────────────────────────────
// § Basic Consumption
// ─────────────────────────────────────────────────────────────────────────────

describe("TokenBucket.consume()", () => {
  it("allows the first request on a new (implicit) bucket", async () => {
    const result = await bucket.consume({ key, tokens: 1, config, now: T0 });
    expect(result.allowed).toBe(true);
    if (result.allowed) {
      expect(result.tokensConsumed).toBe(1);
      expect(result.tokensRemaining).toBeCloseTo(9, 5);
    }
  });

  it("drains the bucket to zero and then rejects", async () => {
    // Consume all 10 tokens
    for (let i = 0; i < 10; i++) {
      const result = await bucket.consume({ key, tokens: 1, config, now: T0 });
      expect(result.allowed).toBe(true);
    }

    // 11th request must be rejected
    const rejected = await bucket.consume({ key, tokens: 1, config, now: T0 });
    expect(rejected.allowed).toBe(false);
    if (!rejected.allowed) {
      expect(rejected.tokensConsumed).toBe(0);
      expect(rejected.tokensRemaining).toBeCloseTo(0, 5);
      expect(rejected.retryAfter).toBeGreaterThan(0);
    }
  });

  it("allows multi-token requests", async () => {
    const result = await bucket.consume({ key, tokens: 5, config, now: T0 });
    expect(result.allowed).toBe(true);
    if (result.allowed) {
      expect(result.tokensRemaining).toBeCloseTo(5, 5);
    }
  });

  it("rejects when requesting more tokens than capacity", async () => {
    const result = await bucket.consume({ key, tokens: 15, config, now: T0 }); // > capacity
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      // Deficit = 15 - 10 = 5 tokens at 2/sec → 2500ms
      expect(result.retryAfter).toBeGreaterThan(0);
    }
  });

  it("provides retryAfter on rejection", async () => {
    // Empty the bucket
    await bucket.consume({ key, tokens: 10, config, now: T0 });

    const rejected = await bucket.consume({ key, tokens: 1, config, now: T0 });
    expect(rejected.allowed).toBe(false);
    if (!rejected.allowed) {
      // 1 token deficit at 2/sec → ceil(500) = 500ms
      expect(rejected.retryAfter).toBe(500);
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § Lazy Refill
// ─────────────────────────────────────────────────────────────────────────────

describe("lazy refill", () => {
  it("refills tokens when time passes between requests", async () => {
    // Consume all tokens at T0
    await bucket.consume({ key, tokens: 10, config, now: T0 });

    // 1 second later: 2 tokens should have refilled
    const t1 = TimestampMs.from(T0 + 1_000);
    const result = await bucket.consume({ key, tokens: 1, config, now: t1 });

    expect(result.allowed).toBe(true);
    if (result.allowed) {
      // Started with 2 (refilled), consumed 1 → 1 remaining
      expect(result.tokensRemaining).toBeCloseTo(1, 5);
    }
  });

  it("supports fractional refill across multiple time increments", async () => {
    // Consume 9 tokens (1 left)
    await bucket.consume({ key, tokens: 9, config, now: T0 });

    // 0.25 seconds later: 0.5 tokens refilled → total 1.5
    const t1 = TimestampMs.from(T0 + 250);
    const result = await bucket.consume({ key, tokens: 1, config, now: t1 });

    expect(result.allowed).toBe(true);
    if (result.allowed) {
      // 1.5 - 1 = 0.5 remaining
      expect(result.tokensRemaining).toBeCloseTo(0.5, 5);
    }
  });

  it("never exceeds capacity during refill", async () => {
    // Wait 100 seconds with full bucket — tokens should stay at 10, not 210
    const t100 = TimestampMs.from(T0 + 100_000);
    const result = await bucket.consume({ key, tokens: 1, config, now: t100 });
    expect(result.allowed).toBe(true);
    if (result.allowed) {
      expect(result.tokensRemaining).toBeCloseTo(9, 5); // not 209!
    }
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § Peek (read-only inspection)
// ─────────────────────────────────────────────────────────────────────────────

describe("TokenBucket.peek()", () => {
  it("returns full capacity for a new bucket", async () => {
    const result = await bucket.peek(key, config, T0);
    expect(result.availableTokens).toBe(10);
  });

  it("reflects tokens after consumption", async () => {
    await bucket.consume({ key, tokens: 3, config, now: T0 });
    const result = await bucket.peek(key, config, T0);
    expect(result.availableTokens).toBeCloseTo(7, 5);
  });

  it("does NOT modify storage (peek is read-only)", async () => {
    await bucket.peek(key, config, T0);
    // After peek, the bucket should still show full (nothing was consumed)
    const result2 = await bucket.consume({ key, tokens: 10, config, now: T0 });
    expect(result2.allowed).toBe(true); // all 10 still available
  });

  it("computes fullAt correctly", async () => {
    await bucket.consume({ key, tokens: 5, config, now: T0 }); // 5 remaining
    const result = await bucket.peek(key, config, T0);
    // 5 tokens to refill at 2/sec → 2500ms → fullAt = T0 + 2500
    expect(result.fullAt).toBe(T0 + 2500);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § Reset
// ─────────────────────────────────────────────────────────────────────────────

describe("TokenBucket.reset()", () => {
  it("restores bucket to full capacity", async () => {
    // Drain the bucket
    await bucket.consume({ key, tokens: 10, config, now: T0 });

    // Reset
    const resetState = await bucket.reset(key, config, T0);
    expect(resetState.tokens).toBe(10);

    // Confirm reset is persisted
    const afterReset = await bucket.peek(key, config, T0);
    expect(afterReset.availableTokens).toBe(10);
  });

  it("allows a new request after reset", async () => {
    await bucket.consume({ key, tokens: 10, config, now: T0 });
    await bucket.reset(key, config, T0);

    const result = await bucket.consume({ key, tokens: 10, config, now: T0 });
    expect(result.allowed).toBe(true);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § Multiple independent buckets
// ─────────────────────────────────────────────────────────────────────────────

describe("multiple users", () => {
  const keyAlice = BucketKey.compose("alice", "api");
  const keyBob = BucketKey.compose("bob", "api");

  it("tracks Alice and Bob independently", async () => {
    // Alice consumes all her tokens
    await bucket.consume({ key: keyAlice, tokens: 10, config, now: T0 });

    // Bob's bucket is unaffected
    const bobResult = await bucket.consume({ key: keyBob, tokens: 1, config, now: T0 });
    expect(bobResult.allowed).toBe(true);
  });

  it("resetting Alice does not affect Bob", async () => {
    await bucket.consume({ key: keyAlice, tokens: 10, config, now: T0 });
    await bucket.consume({ key: keyBob, tokens: 5, config, now: T0 });

    await bucket.reset(keyAlice, config, T0);

    const alicePeek = await bucket.peek(keyAlice, config, T0);
    const bobPeek = await bucket.peek(keyBob, config, T0);

    expect(alicePeek.availableTokens).toBe(10); // reset
    expect(bobPeek.availableTokens).toBeCloseTo(5, 5); // unchanged
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// § Edge cases
// ─────────────────────────────────────────────────────────────────────────────

describe("edge cases", () => {
  it("handles same-millisecond requests correctly", async () => {
    // Two requests at exactly the same timestamp — no refill between them
    await bucket.consume({ key, tokens: 8, config, now: T0 });
    const result = await bucket.consume({ key, tokens: 3, config, now: T0 });
    // 2 tokens left, requesting 3 → should reject
    expect(result.allowed).toBe(false);
  });

  it("handles very high frequency usage without token drift", async () => {
    // 100 requests, each 10ms apart
    let current = T0;
    let allowed = 0;
    let rejected = 0;

    for (let i = 0; i < 100; i++) {
      current = TimestampMs.from(current + 10); // +10ms each
      const result = await bucket.consume({ key, tokens: 1, config, now: current });
      if (result.allowed) allowed++;
      else rejected++;
    }

    // Loop starts at T0+10, runs 100 iterations ending at T0+1000.
    // Bucket starts full (10 tokens). Requests 1-10 drain it.
    // After 10 requests (T0+100), bucket is empty.
    // Requests 11-100: each +10ms = +0.02 tokens refilled per step.
    // To get 1 token, we need 50 steps × 10ms = 500ms.
    // So request at T0+600 (step 60) gets the 1st refill token.
    // At T0+1000 (step 100), only 1 full token has accrued (0.02 * 50 steps = 1.0).
    // So 10 (initial) + 1 (refilled over 500ms after drain) = 11 allowed.
    expect(allowed).toBe(11);
    expect(rejected).toBe(89);

  });

  it("evicts least-recently-used bucket rather than oldest inserted", async () => {
    const lruStorage = new MemoryStorage({ evictionIntervalMs: 0, maxBuckets: 2 });
    const lruBucket = new TokenBucket(lruStorage);
    const k1 = BucketKey.compose("u1", "api");
    const k2 = BucketKey.compose("u2", "api");
    const k3 = BucketKey.compose("u3", "api");

    await lruBucket.consume({ key: k1, tokens: 1, config, now: T0 });
    await lruBucket.consume({ key: k2, tokens: 1, config, now: T0 });
    // Touch k1 so k2 becomes least-recently-used
    await lruBucket.peek(k1, config, T0);
    // Insert k3 → should evict k2, not k1
    await lruBucket.consume({ key: k3, tokens: 1, config, now: T0 });

    expect(await lruStorage.get(k1)).not.toBeNull();
    expect(await lruStorage.get(k2)).toBeNull();
    expect(await lruStorage.get(k3)).not.toBeNull();
    lruStorage.destroy();
  });
});
