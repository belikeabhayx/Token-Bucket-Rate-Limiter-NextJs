/**
 * @module storage/redis-storage
 *
 * Redis-backed storage for the Token Bucket algorithm.
 *
 * ─── Architecture: Why Lua Scripts? ──────────────────────────────────────────
 *
 * Redis is single-threaded. Every command is executed serially.
 * Lua scripts in Redis are treated as a single atomic command:
 *   - The ENTIRE script runs before any other client's command can execute.
 *   - No interleaving is possible.
 *   - This gives us the same atomicity guarantee as a database transaction.
 *
 * Redis commands used:
 *
 *   HGETALL key
 *     Returns all field-value pairs in a hash. We store the bucket state
 *     as a Redis hash (not a JSON string) because hashes are more memory-
 *     efficient for structured data and fields can be updated individually.
 *
 *   HSET key field value [field value ...]
 *     Set multiple fields in a hash atomically.
 *     We always overwrite all fields to ensure consistency.
 *
 *   PEXPIRE key milliseconds
 *     Set a TTL in milliseconds. When the TTL expires, Redis deletes the key.
 *     This is our memory management — buckets that haven't been accessed
 *     expire automatically. We use PEXPIRE (milliseconds) not EXPIRE (seconds)
 *     for precision.
 *
 *   PTTL key
 *     Get remaining TTL in milliseconds. Used for diagnostics.
 *
 * ─── Redis Data Model ────────────────────────────────────────────────────────
 *
 * Key format:   "token-bucket:<userId>:<endpoint>"
 * Type:         Redis Hash
 * Fields:
 *   tokens        float (current token count)
 *   capacity      float (max tokens)
 *   refillRate    float (tokens per second)
 *   lastRefillAt  integer (Unix timestamp in milliseconds)
 *
 * Example Redis state (as seen in redis-cli):
 *
 *   127.0.0.1:6379> HGETALL "token-bucket:alice:login"
 *   1) "tokens"
 *   2) "7.5"
 *   3) "capacity"
 *   4) "10"
 *   5) "refillRate"
 *   6) "2"
 *   7) "lastRefillAt"
 *   8) "1704067200000"
 *
 * ─── Optimistic vs Pessimistic Locking ───────────────────────────────────────
 *
 * Pessimistic: Lock the resource before reading (e.g., `SETNX lock_key`).
 *   Pro: Guaranteed no conflicts.
 *   Con: Lock contention slows down all readers. Lock holder crashing leaves
 *        a stale lock (need TTL + retry logic). Complex to implement correctly.
 *
 * Optimistic: Read, compute, write, check-and-swap.
 *   Uses `WATCH` + `MULTI/EXEC` in Redis. If the key changed between WATCH
 *   and EXEC, the transaction fails and you retry.
 *   Con: High contention = many retries = more Redis round-trips.
 *
 * Lua Script: Neither. The script IS the atomic unit.
 *   The script runs on the Redis server. No network round-trip between
 *   read and write. No lock, no optimistic retry. Just one atomic operation.
 *   This is the standard industry approach for Redis rate limiting.
 *
 * ─── CAP Theorem Implications ────────────────────────────────────────────────
 *
 * Redis (non-clustered) is CP: Consistent + Partition-tolerant.
 * If Redis is unavailable, our rate limiter must decide: fail-open or fail-closed.
 *
 * Redis Cluster: Data is sharded across nodes. Keys in the same hash slot
 * are co-located. Our bucket keys ({userId}:{endpoint}) use hash tags {}
 * to ensure a user's buckets land on the same node, keeping Lua scripts valid.
 * (Lua scripts in cluster mode can only access keys on the same slot.)
 *
 * ─── Clock Drift in Distributed Systems ──────────────────────────────────────
 *
 * We store timestamps as UTC milliseconds (Date.now()).
 * The timestamp is generated on the APPLICATION server, not in the Lua script.
 * This means clock skew between app servers can cause inconsistencies.
 *
 * Example of clock drift bug:
 *   Server A (clock: 12:00:00.000) sends now=1704067200000
 *   Server B (clock: 11:59:59.500) — 500ms behind
 *   Server B sends now=1704067199500
 *   Redis sees: lastRefillAt=1704067200000, now=1704067199500
 *   elapsed = 1704067199500 - 1704067200000 = -500ms  ← backward!
 *
 * Our guard: `math.max(0, elapsed)` in the Lua script handles this.
 *
 * For tighter guarantees, use Redis's own TIME command to get the server's
 * clock — but this adds a round-trip. For rate limiting, clock skew
 * tolerance of a few seconds is generally acceptable.
 */

import type { Redis } from "ioredis";
import type {
  IStorage,
  BucketKey,
  BucketState,
  StorageConsumeParams,
  StorageConsumeOutcome,
} from "../types/index";
import { StorageUnavailable } from "../errors/index";

// ─────────────────────────────────────────────────────────────────────────────
// § The Lua Script
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Atomic Token Bucket Lua Script for Redis.
 *
 * This script is the most important piece of code in the entire Redis backend.
 *
 * Arguments (passed as ARGV in Redis EVAL):
 *   ARGV[1] = now (current timestamp in milliseconds)
 *   ARGV[2] = capacity (max tokens)
 *   ARGV[3] = refillRate (tokens per second)
 *   ARGV[4] = initialTokens (tokens to use if bucket doesn't exist)
 *   ARGV[5] = ttlMs (time-to-live in milliseconds for the Redis key)
 *
 * Keys (passed as KEYS in Redis EVAL):
 *   KEYS[1] = the bucket key (e.g., "token-bucket:alice:login")
 *
 * Returns a Redis array (table in Lua):
 *   [tokens, capacity, refillRate, lastRefillAt]
 *   These are the new state after the update.
 *
 * The script does NOT consume tokens — it only reads and refills.
 * Consuming is done in a separate Lua script (TOKEN_BUCKET_CONSUME_SCRIPT)
 * to keep each script focused and testable.
 *
 * NOTE ON LUA MATH:
 *   Redis uses Lua 5.1. `tonumber()` converts strings to floats.
 *   `math.max()`, `math.min()` work on floats.
 *   We use `tostring()` when storing back because HSET expects strings.
 */
const TOKEN_BUCKET_GETANDUPDATE_SCRIPT = `
-- KEYS[1]: bucket key
-- ARGV[1]: now (ms timestamp)
-- ARGV[2]: capacity
-- ARGV[3]: refillRate (tokens/sec)
-- ARGV[4]: initialTokens
-- ARGV[5]: ttlMs

local key = KEYS[1]
local now = tonumber(ARGV[1])
local capacity = tonumber(ARGV[2])
local refillRate = tonumber(ARGV[3])
local initialTokens = tonumber(ARGV[4])
local ttlMs = tonumber(ARGV[5])

-- Read existing state from Redis hash.
-- HGETALL returns an array: [field1, value1, field2, value2, ...]
local existing = redis.call('HGETALL', key)

local tokens
local lastRefillAt

if #existing == 0 then
  -- Bucket does not exist yet. Initialize it.
  tokens = initialTokens
  lastRefillAt = now
else
  -- Parse existing state. Redis returns all values as strings.
  -- We build a lookup table for cleaner field access.
  local fields = {}
  for i = 1, #existing, 2 do
    fields[existing[i]] = existing[i + 1]
  end

  tokens = tonumber(fields['tokens']) or initialTokens
  lastRefillAt = tonumber(fields['lastRefillAt']) or now

  -- Compute elapsed time since last refill.
  -- math.max guards against backward clocks (negative elapsed).
  local elapsed = math.max(0, (now - lastRefillAt)) / 1000.0

  -- Compute accrued tokens.
  local accrued = elapsed * refillRate

  -- Apply refill, capped at capacity.
  tokens = math.min(capacity, tokens + accrued)
end

-- Persist updated state.
redis.call('HSET', key,
  'tokens',       tostring(tokens),
  'capacity',     tostring(capacity),
  'refillRate',   tostring(refillRate),
  'lastRefillAt', ARGV[1]
)

-- Reset TTL on every access (sliding window TTL).
redis.call('PEXPIRE', key, ttlMs)

-- Return the new state as an array.
return { tostring(tokens), tostring(capacity), tostring(refillRate), ARGV[1] }
`;

/**
 * Separate script for the consume operation.
 *
 * ARGV[6] = tokensRequested
 *
 * Returns the same state array PLUS a consume result:
 *   [tokens, capacity, refillRate, lastRefillAt, consumed]
 *   consumed = "1" if tokens were consumed, "0" if insufficient tokens.
 *
 * The new token count is already stored; the caller reads `consumed` to
 * determine the ConsumeResult discriminant.
 */
const TOKEN_BUCKET_CONSUME_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local capacity = tonumber(ARGV[2])
local refillRate = tonumber(ARGV[3])
local initialTokens = tonumber(ARGV[4])
local ttlMs = tonumber(ARGV[5])
local tokensRequested = tonumber(ARGV[6])

local existing = redis.call('HGETALL', key)

local tokens
local lastRefillAt

if #existing == 0 then
  tokens = initialTokens
  lastRefillAt = now
else
  local fields = {}
  for i = 1, #existing, 2 do
    fields[existing[i]] = existing[i + 1]
  end
  tokens = tonumber(fields['tokens']) or initialTokens
  lastRefillAt = tonumber(fields['lastRefillAt']) or now

  local elapsed = math.max(0, (now - lastRefillAt)) / 1000.0
  local accrued = elapsed * refillRate
  tokens = math.min(capacity, tokens + accrued)
end

local consumed = 0

if tokens >= tokensRequested then
  tokens = tokens - tokensRequested
  consumed = 1
end

redis.call('HSET', key,
  'tokens',       tostring(tokens),
  'capacity',     tostring(capacity),
  'refillRate',   tostring(refillRate),
  'lastRefillAt', ARGV[1]
)
redis.call('PEXPIRE', key, ttlMs)

return { tostring(tokens), tostring(capacity), tostring(refillRate), ARGV[1], tostring(consumed) }
`;

// ─────────────────────────────────────────────────────────────────────────────
// § Helper: parse Redis HGETALL result into BucketState
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Parse the array returned by our Lua scripts into a typed BucketState.
 * The array is [tokens, capacity, refillRate, lastRefillAt] (all strings).
 */
function parseScriptResult(result: unknown[]): BucketState {
  // noUncheckedIndexedAccess requires us to handle undefined explicitly.
  const [tokensStr, capacityStr, refillRateStr, lastRefillAtStr] = result;

  if (
    typeof tokensStr !== "string" ||
    typeof capacityStr !== "string" ||
    typeof refillRateStr !== "string" ||
    typeof lastRefillAtStr !== "string"
  ) {
    throw new Error(
      `Invalid Lua script result: expected 4 strings, got ${JSON.stringify(result)}`,
    );
  }

  return {
    tokens: parseFloat(tokensStr),
    capacity: parseFloat(capacityStr),
    refillRate: parseFloat(refillRateStr),
    lastRefillAt: parseInt(lastRefillAtStr, 10) as import("../types/index").TimestampMs,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// § RedisStorage Options
// ─────────────────────────────────────────────────────────────────────────────

export interface RedisStorageOptions {
  /**
   * TTL for bucket keys in Redis.
   * Buckets expire if not accessed within this duration.
   * Default: 1 hour.
   */
  readonly ttlMs?: number;

  /**
   * Initial tokens for new buckets (defaults to capacity if not set).
   * When provided, overrides BucketConfig.initialTokens for Redis storage.
   */
  readonly defaultInitialTokens?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// § RedisStorage
// ─────────────────────────────────────────────────────────────────────────────

export class RedisStorage implements IStorage {
  private readonly ttlMs: number;
  private readonly defaultInitialTokens: number | undefined;

  constructor(
    private readonly redis: Redis,
    options: RedisStorageOptions = {},
  ) {
    this.ttlMs = options.ttlMs ?? 60 * 60 * 1000; // 1 hour default
    this.defaultInitialTokens = options.defaultInitialTokens;
  }

  /**
   * Atomically refill and attempt to consume tokens in a single Redis Lua script.
   */
  async consume(params: StorageConsumeParams): Promise<StorageConsumeOutcome> {
    const { key, tokensRequested, config, now } = params;
    const initialTokens =
      config.initialTokens ?? this.defaultInitialTokens ?? config.capacity;

    try {
      const result = (await this.redis.eval(
        TOKEN_BUCKET_CONSUME_SCRIPT,
        1,
        key,
        now.toString(),
        config.capacity.toString(),
        config.refillRate.toString(),
        initialTokens.toString(),
        this.ttlMs.toString(),
        tokensRequested.toString(),
      )) as unknown[];

      const state = parseScriptResult(result);
      const consumedStr = result[4];
      if (consumedStr !== "0" && consumedStr !== "1") {
        throw new Error(
          `Invalid Lua consume script result: expected consumed flag "0" or "1", got ${JSON.stringify(consumedStr)}`,
        );
      }

      return {
        allowed: consumedStr === "1",
        state,
      };
    } catch (error) {
      throw new StorageUnavailable({
        storageType: "redis",
        operation: "consume",
        originalError: error,
      });
    }
  }

  /**
   * Atomically get, transform, and store — all in one Lua script.
   *
   * Important: The `updater` function is NOT used in RedisStorage.
   * This is because the updater runs in JavaScript, which would require
   * a round-trip: GET → JS compute → SET. That breaks atomicity.
   *
   * Instead, the Lua script performs the equivalent computation on the
   * Redis server. This means the Lua script and the JavaScript updater
   * in the algorithm must implement the SAME logic.
   *
   * This is the one place where the "pure algorithm" leaks into storage.
   * The tradeoff: atomicity in distributed systems requires pushing
   * computation to the data, not data to the computation.
   *
   * Alternative: Use a distributed lock (SETNX + EXPIRE) and then
   * run JavaScript updater with get/set. More flexible but:
   *   - More Redis commands (3+ per request vs 1 EVAL)
   *   - Lock contention at high concurrency
   *   - Dead lock risk if process crashes while holding lock
   *
   * The Lua approach is simpler, faster, and standard industry practice.
   */
  async getAndUpdate(
    key: BucketKey,
    updater: (current: BucketState | null) => BucketState,
  ): Promise<BucketState> {
    // We must derive the config values from the updater in a special way.
    // The updater is pure — call it with null to get the default initial state.
    // This tells us capacity, refillRate, and initialTokens.
    const defaultState = updater(null);

    try {
      const result = (await this.redis.eval(
        TOKEN_BUCKET_GETANDUPDATE_SCRIPT,
        1, // number of keys
        key, // KEYS[1]
        Date.now().toString(), // ARGV[1]: now
        defaultState.capacity.toString(), // ARGV[2]: capacity
        defaultState.refillRate.toString(), // ARGV[3]: refillRate
        defaultState.tokens.toString(), // ARGV[4]: initialTokens
        this.ttlMs.toString(), // ARGV[5]: ttlMs
      )) as unknown[];

      return parseScriptResult(result);
    } catch (error) {
      throw new StorageUnavailable({
        storageType: "redis",
        operation: "getAndUpdate",
        originalError: error,
      });
    }
  }

  async get(key: BucketKey): Promise<BucketState | null> {
    try {
      const result = await this.redis.hgetall(key);
      if (!result || Object.keys(result).length === 0) return null;

      return {
        tokens: parseFloat(result["tokens"] ?? "0"),
        capacity: parseFloat(result["capacity"] ?? "0"),
        refillRate: parseFloat(result["refillRate"] ?? "0"),
        lastRefillAt: parseInt(result["lastRefillAt"] ?? "0", 10) as import("../types/index").TimestampMs,
      };
    } catch (error) {
      throw new StorageUnavailable({
        storageType: "redis",
        operation: "get",
        originalError: error,
      });
    }
  }

  async set(key: BucketKey, state: BucketState): Promise<void> {
    try {
      const pipeline = this.redis.pipeline();
      pipeline.hset(key, {
        tokens: state.tokens.toString(),
        capacity: state.capacity.toString(),
        refillRate: state.refillRate.toString(),
        lastRefillAt: state.lastRefillAt.toString(),
      });
      pipeline.pexpire(key, this.ttlMs);
      await pipeline.exec();
    } catch (error) {
      throw new StorageUnavailable({
        storageType: "redis",
        operation: "set",
        originalError: error,
      });
    }
  }

  async delete(key: BucketKey): Promise<void> {
    try {
      await this.redis.del(key);
    } catch (error) {
      throw new StorageUnavailable({
        storageType: "redis",
        operation: "delete",
        originalError: error,
      });
    }
  }

  /**
   * Expose the raw Redis client for health checks, flushing in tests, etc.
   * This is NOT part of IStorage — it's an escape hatch for operational needs.
   */
  getClient(): Redis {
    return this.redis;
  }
}
