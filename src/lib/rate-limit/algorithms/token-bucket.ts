/**
 * @module algorithms/token-bucket
 *
 * Token Bucket algorithm implementation.
 *
 * ─── What is a Token Bucket? ─────────────────────────────────────────────────
 *
 * Imagine a physical bucket that:
 *   1. Has a fixed maximum capacity (e.g., 10 tokens).
 *   2. Refills at a constant rate (e.g., 2 tokens/second).
 *   3. Each API request "costs" tokens (e.g., 1 token per request).
 *   4. If the bucket has enough tokens: allow the request, subtract the cost.
 *   5. If not: reject and tell the client when to retry.
 *
 * ─── Why Token Bucket vs Fixed Window? ───────────────────────────────────────
 *
 * Fixed Window: Count requests per 60-second window.
 *
 *   Problem (boundary burst):
 *   Window  |  00:00 → 00:59  |  01:00 → 01:59  |
 *   Limit   |       100       |       100        |
 *   You can send 100 at 00:59 and 100 at 01:00 → 200 requests in 2 seconds.
 *   The "60-second limit" is violated at the boundary.
 *
 * Token Bucket: Bucket starts with 100 tokens, refills at 1.67/sec.
 *
 *   After 100 requests, you're empty. You must wait ~0.6s per additional request.
 *   No boundary burst is possible because tokens are consumed, not counted in a window.
 *   Burst up to capacity is ALLOWED by design — this is a feature, not a bug.
 *   It handles bursty traffic naturally (e.g., a user doing 5 actions quickly).
 *
 * ─── Burst Tolerance ─────────────────────────────────────────────────────────
 *
 * Capacity = 10, refillRate = 1/sec.
 *
 * If the user hasn't sent requests for 10 seconds:
 *   Bucket = full (10 tokens).
 *   They can send 10 requests INSTANTLY.
 *   This is intentional — legitimate bursty usage is permitted.
 *
 * If they try to send 11 immediately:
 *   10 succeed, 1 is rejected.
 *   The rejected request gets Retry-After: 1 second.
 *
 * This models real user behavior better than fixed windows.
 *
 * ─── Steady State ────────────────────────────────────────────────────────────
 *
 * At steady state (user sends exactly 1 request/sec, rate = 1/sec):
 *   Bucket never drains, never fills. Tokens hover at some stable value.
 *   The rate limiter is "transparent" to the user.
 *
 * ─── Race Conditions ─────────────────────────────────────────────────────────
 *
 * With multiple Node.js processes (horizontal scaling):
 *
 *   Process A: read tokens = 5  →  subtract 3  →  write tokens = 2
 *   Process B: read tokens = 5  →  subtract 5  →  write tokens = 0
 *
 *   If these run concurrently, BOTH succeed and actual tokens = 0 or 2.
 *   Net result: 8 tokens consumed when only 5 existed. Rate limit bypassed.
 *
 * Solution: Make read-compute-write ATOMIC.
 *   - In Memory: Node.js is single-threaded; event loop prevents interleaving
 *     WITHIN a single synchronous block. We wrap in a synchronous updater.
 *   - In Redis: We use a Lua script that runs atomically on the Redis server.
 *     Redis is single-threaded; the entire Lua script executes without
 *     interruption. No other command can execute between our read and write.
 */

import type {
  ITokenBucket,
  IStorage,
  ConsumeRequest,
  ConsumeResult,
  PeekResult,
  BucketState,
  BucketKey,
  BucketConfig,
  TimestampMs,
} from "../types/index";
import { TimestampMs as TimestampMsHelper } from "../types/index";
import {
  applyRefill,
  tryConsume,
  createInitialState,
  computeFullAt,
  computeTimeToFull,
  computeRetryAfterMs,
} from "../utils/math";
import { InvalidConfiguration } from "../errors/index";

// ─────────────────────────────────────────────────────────────────────────────
// § Token Bucket Implementation
// ─────────────────────────────────────────────────────────────────────────────

export class TokenBucket implements ITokenBucket {
  /**
   * @param storage - Any IStorage implementation (Memory or Redis).
   *                  The algorithm is completely agnostic to which one.
   *                  This is constructor injection — the only correct way
   *                  to do DI without a container in TypeScript.
   */
  constructor(private readonly storage: IStorage) {}

  // ───────────────────────────────────────────────────────────────────────────
  // § consume()
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * The hot path — called on every rate-limited request.
   *
   * Request flow:
   *   1. storage.getAndUpdate() is called with an updater function.
   *   2. The updater receives the CURRENT state (or null if bucket is new).
   *   3. The updater computes the refill (lazy, based on elapsed time).
   *   4. The updater attempts to consume tokens.
   *   5. The updater returns the new state.
   *   6. storage persists the new state ATOMICALLY.
   *   7. We wrap the stored state into a ConsumeResult.
   *
   * The outcome (allowed/rejected) is encoded in the returned state.
   * We use a small trick: we store a negative "reserved" field... actually
   * we solve this differently: the updater always succeeds and stores the new state,
   * but we need to know whether the request was allowed. We do this by comparing
   * the token count before and after: if tokens decreased by exactly `tokensRequested`,
   * it was allowed. Otherwise it was rejected.
   *
   * Actually, the cleaner pattern is to compute the result OUTSIDE the updater
   * and capture it via closure. The updater is a pure state transform — the
   * result is captured in a closure variable. See implementation below.
   */
  async consume(request: ConsumeRequest): Promise<ConsumeResult> {
    const { key, tokens: tokensRequested, config, now } = request;

    if (!Number.isFinite(tokensRequested) || tokensRequested <= 0) {
      throw new InvalidConfiguration({
        field: "tokens",
        value: tokensRequested,
        reason: "must be a finite positive number",
      });
    }

    // If the storage backend provides a native atomic consume (e.g. Redis Lua script),
    // delegate directly so read-refill-consume-write executes atomically on the server.
    if (this.storage.consume) {
      const { allowed, state } = await this.storage.consume({
        key,
        tokensRequested,
        config,
        now,
      });

      if (allowed) {
        return {
          allowed: true,
          state,
          tokensConsumed: tokensRequested,
          tokensRemaining: state.tokens,
        };
      }

      const deficit = tokensRequested - state.tokens;
      const retryAfterMs = computeRetryAfterMs(deficit, state.refillRate);
      const resetAt = TimestampMsHelper.from(now + retryAfterMs);

      return {
        allowed: false,
        state,
        tokensConsumed: 0,
        tokensRemaining: state.tokens,
        retryAfter: retryAfterMs as import("../types/index").DurationMs,
        resetAt,
      };
    }

    // We capture the consume outcome via closure.
    // The updater runs synchronously inside getAndUpdate (guaranteed by the
    // storage contract), so this variable is set before getAndUpdate returns.
    let outcome: ReturnType<typeof tryConsume> | null = null;

    const newState = await this.storage.getAndUpdate(key, (current) => {
      // 1. Get or create the bucket state.
      const rawState = current ?? createInitialState(config, now);

      // 2. Apply lazy refill: compute tokens that have accrued since lastRefillAt.
      const refilledState = applyRefill(rawState, now);

      // 3. Attempt to consume the requested tokens.
      outcome = tryConsume(refilledState, tokensRequested);

      if (outcome.success) {
        // Return the state with tokens subtracted.
        return outcome.newState;
      } else {
        // Return the state UNCHANGED (we don't subtract anything on rejection).
        return refilledState;
      }
    });

    // TypeScript needs this assertion because it can't prove that the
    // updater ran synchronously. We know it did — see the storage contract.
    const resolvedOutcome = outcome as ReturnType<typeof tryConsume> | null;

    if (resolvedOutcome === null) {
      // This should never happen if storage.getAndUpdate is implemented correctly.
      throw new Error(
        "BUG: storage.getAndUpdate did not call the updater. " +
          "Check your storage implementation — the updater must be called synchronously.",
      );
    }

    if (resolvedOutcome.success) {
      return {
        allowed: true,
        state: newState,
        tokensConsumed: resolvedOutcome.tokensConsumed,
        tokensRemaining: newState.tokens,
      };
    } else {
      const retryAfterMs = resolvedOutcome.retryAfterMs;
      const resetAt = TimestampMsHelper.from(now + retryAfterMs);

      return {
        allowed: false,
        state: newState,
        tokensConsumed: 0,
        tokensRemaining: newState.tokens,
        retryAfter: retryAfterMs as import("../types/index").DurationMs,
        resetAt,
      };
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // § peek()
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Read-only inspection. Does NOT consume tokens and does NOT update storage.
   *
   * Use cases:
   *   - Dashboard polling to show current bucket state.
   *   - Preflight check before a batch operation.
   *   - Health checks.
   *
   * Note: The result is a snapshot. By the time you act on it, the state
   * may have changed. Don't use peek() + then conditionally consume() —
   * that's a TOCTOU bug. Always go straight to consume().
   */
  async peek(key: BucketKey, config: BucketConfig, now: TimestampMs): Promise<PeekResult> {
    const stored = await this.storage.get(key);
    const raw = stored ?? createInitialState(config, now);
    const refilled = applyRefill(raw, now);

    return {
      state: refilled,
      availableTokens: refilled.tokens,
      fullAt: computeFullAt(refilled, now),
      timeToFull: computeTimeToFull(refilled, now),
    };
  }

  // ───────────────────────────────────────────────────────────────────────────
  // § reset()
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Reset the bucket to its initial state (full).
   *
   * This is an unconditional overwrite — it does NOT need to be atomic
   * because we're not doing a read-modify-write. We're writing a known value.
   *
   * Use cases:
   *   - Admin panel: "clear rate limit for user X"
   *   - Tests: reset between test cases
   *   - User login: reset their login bucket after successful auth (optional)
   */
  async reset(key: BucketKey, config: BucketConfig, now: TimestampMs): Promise<BucketState> {
    const initialState = createInitialState(config, now);
    await this.storage.set(key, initialState);
    return initialState;
  }
}
