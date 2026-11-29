/**
 * @module errors/index
 *
 * Custom error hierarchy for the Token Bucket rate limiter.
 *
 * Design decisions:
 * 1. Every error extends a base `RateLimitError` so callers can catch the
 *    entire family with a single `instanceof RateLimitError` check.
 * 2. Each error carries typed metadata (not just a message string) so
 *    structured loggers can serialize it without parsing strings.
 * 3. We DON'T throw `RateLimitExceeded` in normal flow — that case returns
 *    a `ConsumeResult` with `allowed: false`. This class exists for cases
 *    where a higher-level component (e.g., middleware) needs to signal
 *    the error through an existing exception-based boundary (e.g., Next.js).
 */

import type { BucketKey, DurationMs, TimestampMs } from "../types/index";

// ─────────────────────────────────────────────────────────────────────────────
// § Base Error
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Base class for all rate-limit errors.
 *
 * ### Why generic with `object` constraint?
 *
 * We want each subclass to expose a strongly typed `context` (e.g.,
 * `RateLimitExceededContext`) without unsafe casts. The naive approach —
 * `public override readonly context: RateLimitExceededContext` on the
 * subclass — fails because TypeScript requires the overriding property to
 * be assignable to the base class type (`Record<string, unknown>`).
 *
 * `Record<string, unknown>` carries an index signature `[key: string]: unknown`,
 * meaning *any* string key is valid to access. A concrete interface like
 * `RateLimitExceededContext` does NOT have an index signature, so it cannot
 * satisfy that constraint — TypeScript has no proof that `context["anyKey"]`
 * is safe.
 *
 * With `noUncheckedIndexedAccess: true` in tsconfig this is even stricter:
 * `Record<string, unknown>` as a generic constraint requires the index
 * signature to be present on the type argument itself.
 *
 * ### Solution: constrain with `object`, not `Record<string, unknown>`
 *
 * `object` means "any non-primitive value". Every interface and class instance
 * satisfies it — no index signature required. This lets concrete context types
 * (plain interfaces) satisfy the constraint without structural gymnastics.
 *
 * The *default* type argument remains `Record<string, unknown>` so callers
 * holding a plain `RateLimitError` reference (without a type argument) still
 * get a useful, iterable context type.
 *
 * Callers with a concrete subclass type get the fully typed context.
 * No unsafe casts anywhere.
 */
export abstract class RateLimitError<
  TContext extends object = Record<string, unknown>,
> extends Error {
  /** Machine-readable error code. Stable across versions. */
  abstract readonly code: string;

  constructor(
    message: string,
    /** Additional structured context for logging/monitoring. */
    public readonly context: TContext,
  ) {
    super(message);
    // Fix the prototype chain — required when extending built-in classes in TypeScript
    // compiled to ES5/ES2017. Without this, `instanceof` breaks.
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = new.target.name;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § Rate Limit Exceeded
// ─────────────────────────────────────────────────────────────────────────────

export interface RateLimitExceededContext {
  readonly key: BucketKey;
  readonly tokensRequested: number;
  readonly tokensAvailable: number;
  readonly retryAfter: DurationMs;
  readonly resetAt: TimestampMs;
}

/**
 * Thrown when middleware wants to propagate a 429 through Next.js's
 * exception-based boundary. In the core algorithm, we return a discriminated
 * union instead of throwing — this error is only for the HTTP adapter layer.
 */
export class RateLimitExceeded extends RateLimitError<RateLimitExceededContext> {
  readonly code = "RATE_LIMIT_EXCEEDED" as const;

  constructor(context: RateLimitExceededContext) {
    super(
      `Rate limit exceeded for bucket "${context.key}". ` +
        `Requested ${context.tokensRequested} tokens, only ${context.tokensAvailable} available. ` +
        `Retry after ${context.retryAfter}ms.`,
      context,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § Storage Unavailable
// ─────────────────────────────────────────────────────────────────────────────

export interface StorageUnavailableContext {
  readonly storageType: "memory" | "redis";
  readonly operation: "get" | "set" | "delete" | "getAndUpdate" | "consume";
  readonly originalError: unknown;
}

/**
 * Thrown when the storage backend is unreachable or returns an unexpected error.
 *
 * Design note on fail-open vs fail-closed:
 * - Fail-open: if Redis is down, allow requests (availability > rate limiting).
 *   Risk: can allow abuse during outages.
 * - Fail-closed: if Redis is down, reject all requests (safety > availability).
 *   Risk: your service goes down when Redis goes down.
 *
 * The service layer catches this error and implements the chosen strategy.
 * The default in this project is fail-open for search/demo, fail-closed for login.
 */
export class StorageUnavailable extends RateLimitError<StorageUnavailableContext> {
  readonly code = "STORAGE_UNAVAILABLE" as const;

  constructor(context: StorageUnavailableContext) {
    super(
      `Storage backend (${context.storageType}) unavailable during ${context.operation} operation.`,
      context,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § Invalid Configuration
// ─────────────────────────────────────────────────────────────────────────────

export interface InvalidConfigurationContext {
  readonly field: string;
  readonly value: unknown;
  readonly reason: string;
}

/**
 * Thrown during startup when a BucketConfig fails validation.
 * This is a programming error (wrong config), not a runtime error.
 * It should crash the app fast, not be caught and swallowed.
 */
export class InvalidConfiguration extends RateLimitError<InvalidConfigurationContext> {
  readonly code = "INVALID_CONFIGURATION" as const;

  constructor(context: InvalidConfigurationContext) {
    super(
      `Invalid rate limit configuration: field "${context.field}" has value ` +
        `${JSON.stringify(context.value)} — ${context.reason}`,
      context,
    );
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// § Type guard utilities
// ─────────────────────────────────────────────────────────────────────────────

export function isRateLimitError(error: unknown): error is RateLimitError {
  return error instanceof RateLimitError;
}

export function isRateLimitExceeded(error: unknown): error is RateLimitExceeded {
  return error instanceof RateLimitExceeded;
}

export function isStorageUnavailable(error: unknown): error is StorageUnavailable {
  return error instanceof StorageUnavailable;
}
