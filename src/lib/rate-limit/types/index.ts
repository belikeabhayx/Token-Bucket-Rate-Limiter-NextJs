/**
 * @module types/index
 *
 * Central type definitions for the Token Bucket rate limiter.
 *
 * Design philosophy:
 * - All public-facing types live here. Internals can have their own types
 *   co-located with the implementation, but anything crossing module
 *   boundaries must be declared here for discoverability.
 * - We use branded types for identifiers to prevent accidental mixing.
 * - We prefer `readonly` everywhere to push toward immutability.
 * - Discriminated unions for results (never throw across module boundaries).
 */

// ─────────────────────────────────────────────────────────────────────────────
// § Branded Types
// ─────────────────────────────────────────────────────────────────────────────

/**
 * A branded type forces the caller to explicitly assert the type.
 * This prevents accidentally passing a raw string where a BucketKey is expected.
 *
 * Implementation note: `& { readonly __brand: B }` adds a phantom property
 * that only exists at the type level — no runtime overhead.
 */
type Brand<T, B extends string> = T & { readonly __brand: B };

/** Identifies a unique rate-limit bucket (usually: algorithm:userId:endpoint). */
export type BucketKey = Brand<string, "BucketKey">;

/** A Unix timestamp in milliseconds (matches Date.now() return type). */
export type TimestampMs = Brand<number, "TimestampMs">;

/** A duration expressed in milliseconds. */
export type DurationMs = Brand<number, "DurationMs">;

/** Identifies a user or client (IP, session ID, user ID, etc.). */
export type UserId = Brand<string, "UserId">;

// ─────────────────────────────────────────────────────────────────────────────
// § Helper constructors for branded types
// These are the ONLY place where you create branded values from raw primitives.
// ─────────────────────────────────────────────────────────────────────────────

export const BucketKey = {
  create: (value: string): BucketKey => value as BucketKey,
  /** Canonical format: `token-bucket:<userId>:<endpoint>` (segments URI-encoded to prevent `:` collisions) */
  compose: (userId: string, endpoint: string): BucketKey =>
    `token-bucket:${encodeURIComponent(userId)}:${encodeURIComponent(endpoint)}` as BucketKey,
} as const;

export const TimestampMs = {
  now: (): TimestampMs => Date.now() as TimestampMs,
  from: (ms: number): TimestampMs => ms as TimestampMs,
} as const;

export const DurationMs = {
  from: (ms: number): DurationMs => ms as DurationMs,
  fromSeconds: (s: number): DurationMs => (s * 1000) as DurationMs,
  fromMinutes: (m: number): DurationMs => (m * 60 * 1000) as DurationMs,
} as const;

export const UserId = {
  from: (value: string): UserId => value as UserId,
  anonymous: (): UserId => "anonymous" as UserId,
} as const;

// ─────────────────────────────────────────────────────────────────────────────
// § Bucket State
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The persistent state of a single token bucket.
 *
 * This is what gets stored in Redis / MemoryStorage.
 * It must be serializable (no methods, no class instances).
 *
 * Fields:
 *   tokens         — current token count (may be fractional, e.g. 2.7 tokens)
 *   capacity       — maximum tokens the bucket can hold
 *   refillRate     — tokens added per second (may be fractional, e.g. 0.5 token/sec)
 *   lastRefillAt   — when we last computed a refill (used to calculate elapsed time)
 *
 * Why store lastRefillAt instead of a "next refill" time?
 * Because we refill lazily — only when a request arrives. Storing the last
 * refill timestamp lets us compute how many tokens accumulated since then
 * without needing a background timer. This is called "lazy refill" and is
 * the standard approach for memory-efficient rate limiting.
 */
export interface BucketState {
  readonly tokens: number;
  readonly capacity: number;
  readonly refillRate: number; // tokens per second
  readonly lastRefillAt: TimestampMs;
}

// ─────────────────────────────────────────────────────────────────────────────
// § Bucket Configuration
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Static configuration for a rate-limit bucket.
 * Separating config from state allows us to update config without
 * clearing existing bucket state.
 */
export interface BucketConfig {
  /** Maximum number of tokens the bucket can hold. */
  readonly capacity: number;

  /** How many tokens per second are added. Supports fractional values. */
  readonly refillRate: number;

  /**
   * Initial token count when the bucket is first created.
   * Defaults to `capacity` if not specified (bucket starts full).
   */
  readonly initialTokens?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// § Consume Request & Result (Discriminated Union)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Input to the consume() operation.
 */
export interface ConsumeRequest {
  readonly key: BucketKey;
  readonly tokens: number; // how many tokens this request costs
  readonly config: BucketConfig;
  readonly now: TimestampMs; // caller provides time for testability
}

/**
 * Discriminated union result from consume().
 *
 * Why a discriminated union instead of throwing?
 * - Rate limit exceeded is NOT an exceptional case — it's normal operation.
 * - Throwing for control flow is an anti-pattern (expensive, invisible to callers).
 * - With a union, the caller is FORCED by TypeScript to handle both cases.
 *   They cannot forget the error path.
 *
 * Usage:
 *   const result = await bucket.consume(request);
 *   if (result.allowed) {
 *     // result.state is the new BucketState
 *   } else {
 *     // result.retryAfter tells client when to retry
 *   }
 */
export type ConsumeResult =
  | {
      readonly allowed: true;
      readonly state: BucketState;
      readonly tokensConsumed: number;
      readonly tokensRemaining: number;
    }
  | {
      readonly allowed: false;
      readonly state: BucketState; // current state (unchanged)
      readonly tokensConsumed: 0;
      readonly tokensRemaining: number;
      readonly retryAfter: DurationMs; // milliseconds until enough tokens accrue
      readonly resetAt: TimestampMs; // absolute time when bucket refills to requested amount
    };

// ─────────────────────────────────────────────────────────────────────────────
// § Peek Result
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Result from peek() — inspects current state without mutating it.
 */
export interface PeekResult {
  readonly state: BucketState;
  /** Tokens available right now (accounting for any pending refill). */
  readonly availableTokens: number;
  /** When will the bucket be completely full? */
  readonly fullAt: TimestampMs;
  /** How long until the bucket is completely full? */
  readonly timeToFull: DurationMs;
}

// ─────────────────────────────────────────────────────────────────────────────
// § Token Bucket Algorithm Interface
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The core algorithm interface.
 *
 * Key design decisions:
 * 1. All methods are async — even MemoryStorage wraps results in Promises
 *    so the interface is uniform. You can swap MemoryStorage for Redis
 *    without changing any call sites.
 * 2. `now` is always injected (never called internally) for testability.
 *    This means tests can simulate time without mocking Date.now().
 * 3. Methods return values, never throw for expected error cases.
 */
export interface ITokenBucket {
  /**
   * Attempt to consume `tokens` from the bucket.
   * Returns `allowed: true` if tokens were available, `allowed: false` otherwise.
   * This is the primary hot-path operation — it must be atomic.
   */
  consume(request: ConsumeRequest): Promise<ConsumeResult>;

  /**
   * Inspect the current bucket state without modifying it.
   * Useful for preflight checks and dashboard polling.
   */
  peek(key: BucketKey, config: BucketConfig, now: TimestampMs): Promise<PeekResult>;

  /**
   * Force a reset of the bucket to its initial state.
   * Used for testing, admin operations, or clearing a user's bucket.
   */
  reset(key: BucketKey, config: BucketConfig, now: TimestampMs): Promise<BucketState>;
}

// ─────────────────────────────────────────────────────────────────────────────
// § Storage Interface
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The storage abstraction layer.
 *
 * The algorithm NEVER imports Redis or Map directly.
 * It always depends on this interface. This is Dependency Inversion.
 *
 * Atomic requirement:
 * The `getAndUpdate` operation MUST be atomic — read and write happen as one
 * indivisible unit. In Redis, this is achieved with a Lua script. In Memory,
 * this is achieved because Node.js is single-threaded (no concurrent read/write
 * within a single event loop tick).
 */
export interface StorageConsumeParams {
  readonly key: BucketKey;
  readonly tokensRequested: number;
  readonly config: BucketConfig;
  readonly now: TimestampMs;
}

export interface StorageConsumeOutcome {
  readonly allowed: boolean;
  readonly state: BucketState;
}

export interface IStorage {
  /**
   * Optional atomic consume operation for distributed backends (like Redis)
   * where the read-refill-consume-write cycle must execute server-side (e.g., Lua)
   * rather than via a JavaScript updater callback.
   */
  consume?(params: StorageConsumeParams): Promise<StorageConsumeOutcome>;

  /**
   * Atomically: get the current state, apply the updater function, and persist.
   *
   * @param key      - Bucket identifier
   * @param updater  - Pure function that computes new state from current state
   *                   (receives `null` if the bucket doesn't exist yet)
   * @returns The new state after the update
   *
   * Why take an updater function instead of separate get/set?
   * Because get + set as two separate operations has a TOCTOU (time-of-check
   * time-of-use) race condition. Between your get and your set, another request
   * on a different Node.js instance could also read and write. The updater
   * pattern ensures the comparison and write are atomic.
   */
  getAndUpdate(
    key: BucketKey,
    updater: (current: BucketState | null) => BucketState,
  ): Promise<BucketState>;

  /**
   * Read without writing. Used by peek().
   */
  get(key: BucketKey): Promise<BucketState | null>;

  /**
   * Write unconditionally. Used by reset().
   */
  set(key: BucketKey, state: BucketState): Promise<void>;

  /**
   * Remove a bucket entirely.
   */
  delete(key: BucketKey): Promise<void>;
}

// ─────────────────────────────────────────────────────────────────────────────
// § Rate Limit HTTP Headers (RFC 6585 / draft-ietf-httpapi-ratelimit-headers)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Standard rate limit response headers.
 *
 * X-RateLimit-Limit     — The maximum number of requests allowed in the window.
 * X-RateLimit-Remaining — How many requests remain before being rate limited.
 * X-RateLimit-Reset     — Unix timestamp (seconds) when the bucket resets.
 * Retry-After           — Seconds to wait before retrying (only on 429 response).
 *
 * Note: RFC 6585 defines `Retry-After` in seconds (integer). We store as
 * milliseconds internally and convert at the HTTP boundary.
 */
export interface RateLimitHeaders {
  readonly "X-RateLimit-Limit": string;
  readonly "X-RateLimit-Remaining": string;
  readonly "X-RateLimit-Reset": string;
  readonly "Retry-After"?: string; // only present when allowed: false
}

// ─────────────────────────────────────────────────────────────────────────────
// § Request Context (what the middleware extracts from a Next.js request)
// ─────────────────────────────────────────────────────────────────────────────

export interface RateLimitContext {
  readonly userId: UserId;
  readonly endpoint: string;
  readonly config: BucketConfig;
  readonly now: TimestampMs;
}

// ─────────────────────────────────────────────────────────────────────────────
// § Log Entry (structured logging)
// ─────────────────────────────────────────────────────────────────────────────

export type RateLimitDecision = "allowed" | "rejected";

export interface RateLimitLogEntry {
  readonly timestamp: TimestampMs;
  readonly userId: UserId;
  readonly endpoint: string;
  readonly decision: RateLimitDecision;
  readonly tokensConsumed: number;
  readonly tokensRemaining: number;
  readonly bucketCapacity: number;
  readonly latencyMs: number;
  readonly retryAfterMs?: number; // only present when decision === "rejected"
}

// ─────────────────────────────────────────────────────────────────────────────
// § Metrics (Prometheus-compatible)
// ─────────────────────────────────────────────────────────────────────────────

export interface RateLimitMetrics {
  readonly requestsAllowed: number;
  readonly requestsRejected: number;
  readonly tokensConsumed: number;
  readonly tokensRefilled: number;
  readonly averageLatencyMs: number;
  readonly p99LatencyMs: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// § SSE Event Shape (for realtime dashboard)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Events streamed to the frontend over Server-Sent Events.
 * Using a discriminated union ensures the frontend handles every event type.
 */
export type SSEEvent =
  | { readonly type: "bucket-update"; readonly payload: BucketState & { key: BucketKey } }
  | { readonly type: "request-log"; readonly payload: RateLimitLogEntry }
  | { readonly type: "metrics-update"; readonly payload: RateLimitMetrics }
  | { readonly type: "connected"; readonly payload: { timestamp: TimestampMs } };
