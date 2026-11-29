/**
 * @module utils/math
 *
 * Pure math utilities for the Token Bucket algorithm.
 *
 * All functions here are pure (no side effects, no I/O, no global state).
 * This makes them trivially testable — no mocks required.
 *
 * ─── Floating-Point Precision Notes ──────────────────────────────────────────
 *
 * JavaScript uses IEEE-754 double-precision (64-bit) floats.
 * This gives us ~15–17 significant decimal digits.
 *
 * Token bucket math involves:
 *   - Division: elapsed = (now - last) / 1000
 *   - Multiplication: newTokens = elapsed * rate
 *   - Addition: tokens = current + newTokens
 *
 * Known hazards:
 *   0.1 + 0.2 === 0.30000000000000004  (not 0.3)
 *   2.5 * 2   === 5.0                  (exact — powers of 2 are fine)
 *
 * Mitigation strategy:
 *   1. We clamp result to [0, capacity] — prevents drift above capacity.
 *   2. We never round mid-computation — rounding early causes cascading error.
 *   3. For comparisons (tokens >= requested), we do NOT add epsilon tolerances.
 *      The bucket allows requests only when it clearly has enough tokens.
 *      Being slightly conservative (rejecting when tokens = 0.9999999 for 1.0
 *      requested) is correct and safe behavior, not a bug.
 *   4. retryAfter uses Math.ceil — we always round UP wait times (never tell
 *      a client to retry too early).
 *
 * ─── Clock Notes ─────────────────────────────────────────────────────────────
 *
 * Date.now() returns wall-clock time (UTC milliseconds since Unix epoch).
 * It CAN go backward if:
 *   - NTP synchronizes the system clock
 *   - The VM is paused and resumed (e.g., laptop sleep)
 *   - The host OS clock is manually adjusted
 *
 * We guard against backward clocks by clamping elapsed time to >= 0.
 * A negative elapsed time would produce a NEGATIVE refill (tokens decrease),
 * which is a subtle but catastrophic bug.
 *
 * process.hrtime.bigint() gives a monotonic clock (guaranteed never goes backward)
 * but is NOT synchronized across processes or machines, so it's useless for
 * distributed rate limiting (two Node processes on different machines would have
 * different hrtime origins).
 *
 * Resolution:
 *   Node.js: Date.now() has ~1ms resolution (sufficient for our purposes).
 *   V8's timer coalescing: at very high frequency, multiple calls within
 *   the same millisecond return the same value — this is fine, we just
 *   compute 0ms elapsed and add 0 tokens.
 */

import type { BucketState, BucketConfig, DurationMs, TimestampMs } from "../types/index";
import { DurationMs as DurationMsHelper } from "../types/index";
import { InvalidConfiguration } from "../errors/index";


// ─────────────────────────────────────────────────────────────────────────────
// § Core Algorithm: Refill Calculation
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Compute how many tokens have accrued since `lastRefillAt`.
 *
 * This is the heart of the lazy refill model:
 * - We do NOT use a background timer.
 * - We compute the refill ON DEMAND when a request arrives.
 * - This is more efficient and avoids timer drift across multiple processes.
 *
 * Formula:
 *   elapsedSeconds = max(0, now - lastRefillAt) / 1000
 *   newTokens      = elapsedSeconds × refillRate
 *
 * The max(0, ...) guard protects against backward clocks.
 *
 * @param now          - Current timestamp in ms
 * @param lastRefillAt - Timestamp of last refill in ms
 * @param refillRate   - Tokens per second (may be fractional)
 * @returns            - New tokens to add (may be fractional, >= 0)
 */
export function computeAccruedTokens(
  now: TimestampMs,
  lastRefillAt: TimestampMs,
  refillRate: number,
): number {
  const elapsedMs = Math.max(0, now - lastRefillAt);
  const elapsedSeconds = elapsedMs / 1000;
  return elapsedSeconds * refillRate;
}

/**
 * Apply a refill to a bucket state, returning the new state.
 *
 * Does NOT mutate the input — returns a new BucketState object.
 * Immutability here prevents subtle bugs where multiple code paths
 * share a reference to the same state.
 *
 * @param state - Current bucket state
 * @param now   - Current timestamp (becomes the new lastRefillAt)
 * @returns     - New bucket state with updated tokens and timestamp
 */
export function applyRefill(state: BucketState, now: TimestampMs): BucketState {
  const accrued = computeAccruedTokens(now, state.lastRefillAt, state.refillRate);
  const newTokens = Math.min(state.capacity, state.tokens + accrued);

  return {
    ...state,
    tokens: newTokens,
    lastRefillAt: now,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// § Core Algorithm: Consume
// ─────────────────────────────────────────────────────────────────────────────

export type ConsumeOutcome =
  | { readonly success: true; readonly newState: BucketState; readonly tokensConsumed: number }
  | {
      readonly success: false;
      readonly currentState: BucketState;
      readonly retryAfterMs: number;
    };

/**
 * Attempt to consume tokens from a (already-refilled) bucket state.
 *
 * Caller must call applyRefill() first to get the up-to-date state.
 * Separating refill from consume allows them to be composed differently
 * (e.g., peek uses refill but not consume).
 *
 * @param state           - Current state (AFTER applyRefill has been called)
 * @param tokensRequested - How many tokens this request costs
 * @returns               - Success with new state, or failure with retry info
 */
export function tryConsume(state: BucketState, tokensRequested: number): ConsumeOutcome {
  if (!Number.isFinite(tokensRequested) || tokensRequested <= 0) {
    throw new InvalidConfiguration({
      field: "tokensRequested",
      value: tokensRequested,
      reason: "must be a finite positive number",
    });
  }

  if (state.tokens >= tokensRequested) {
    return {
      success: true,
      tokensConsumed: tokensRequested,
      newState: {
        ...state,
        tokens: state.tokens - tokensRequested,
      },
    };
  }

  // Not enough tokens. Compute how long until we'd have enough.
  const deficit = tokensRequested - state.tokens;
  const retryAfterMs = computeRetryAfterMs(deficit, state.refillRate);

  return {
    success: false,
    currentState: state,
    retryAfterMs,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// § Timing Calculations
// ─────────────────────────────────────────────────────────────────────────────

/**
 * How many milliseconds until `deficit` tokens have accrued?
 *
 * Formula: (deficit / refillRate) * 1000
 * We use Math.ceil to round up — always safer to tell a client to wait
 * slightly longer than to tell them to retry before tokens are ready.
 *
 * Edge case: refillRate = 0 means the bucket never refills.
 * In practice this config is invalid (caught during validation), but
 * we guard here to avoid Infinity or NaN.
 *
 * @param deficit     - Tokens needed (how short we are)
 * @param refillRate  - Tokens per second
 * @returns           - Milliseconds to wait (always a positive integer)
 */
export function computeRetryAfterMs(deficit: number, refillRate: number): number {
  if (refillRate <= 0) {
    // Bucket never refills — practically infinite wait.
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.ceil((deficit / refillRate) * 1000);
}

/**
 * When will the bucket be completely full?
 *
 * @param state - Current bucket state
 * @param now   - Current timestamp
 * @returns     - Absolute timestamp (ms) when tokens === capacity
 */
export function computeFullAt(state: BucketState, now: TimestampMs): TimestampMs {
  const deficit = state.capacity - state.tokens;
  if (deficit <= 0) return now; // already full
  const msUntilFull = computeRetryAfterMs(deficit, state.refillRate);
  return (now + msUntilFull) as TimestampMs;
}

/**
 * How long until the bucket is completely full?
 */
export function computeTimeToFull(state: BucketState, now: TimestampMs): DurationMs {
  const fullAt = computeFullAt(state, now);
  return DurationMsHelper.from(Math.max(0, fullAt - now));
}

// ─────────────────────────────────────────────────────────────────────────────
// § Configuration Helpers
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Create an initial BucketState from a BucketConfig.
 * The bucket starts at `initialTokens ?? capacity` (full by default).
 */
export function createInitialState(config: BucketConfig, now: TimestampMs): BucketState {
  return {
    tokens: config.initialTokens ?? config.capacity,
    capacity: config.capacity,
    refillRate: config.refillRate,
    lastRefillAt: now,
  };
}

/**
 * Validate a BucketConfig and throw InvalidConfiguration if it's wrong.
 * Call this at application startup, not on every request.
 */
export function validateConfig(config: BucketConfig): void {
  if (!Number.isFinite(config.capacity) || config.capacity <= 0) {
    throw new InvalidConfiguration({
      field: "capacity",
      value: config.capacity,
      reason: "must be a finite positive number",
    });
  }

  if (!Number.isFinite(config.refillRate) || config.refillRate < 0) {
    throw new InvalidConfiguration({
      field: "refillRate",
      value: config.refillRate,
      reason: "must be a finite number >= 0 (use 0 for a one-time bucket that never refills)",
    });
  }

  if (
    config.initialTokens !== undefined &&
    (!Number.isFinite(config.initialTokens) ||
      config.initialTokens < 0 ||
      config.initialTokens > config.capacity)
  ) {
    throw new InvalidConfiguration({
      field: "initialTokens",
      value: config.initialTokens,
      reason: `must be a finite number between 0 and capacity (${config.capacity})`,
    });
  }
}
