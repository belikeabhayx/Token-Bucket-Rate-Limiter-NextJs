/**
 * @module storage/memory-storage
 *
 * In-memory storage backend for the Token Bucket algorithm.
 *
 * ─── When to use MemoryStorage ───────────────────────────────────────────────
 *
 * Use MemoryStorage when:
 *   ✅ Single-process deployment (1 Dyno, 1 Lambda, 1 container)
 *   ✅ Development and testing
 *   ✅ You accept losing rate-limit state on process restart
 *   ✅ Ultra-low latency (no network I/O, ~microseconds)
 *
 * Do NOT use MemoryStorage when:
 *   ❌ Multiple Node.js processes (state is not shared between processes)
 *   ❌ Serverless (each Lambda invocation is a new process = empty state)
 *   ❌ You need state to survive process restart
 *   ❌ Horizontal scaling (each instance has its own counter)
 *
 * ─── Why Not a Raw Map? ──────────────────────────────────────────────────────
 *
 * We could use a plain `Map<BucketKey, BucketState>` and expose get/set.
 * The problem: we'd need to do:
 *
 *   const state = map.get(key)
 *   const newState = updater(state)
 *   map.set(key, newState)
 *
 * This is three operations. In a synchronous Node.js context, no other
 * request can run between them (event loop is single-threaded).
 * BUT: if the updater were async, another microtask could run between
 * the get and set. To prevent this at the design level, we make the
 * updater synchronous and wrap it in a single method: getAndUpdate().
 *
 * ─── Memory Management ───────────────────────────────────────────────────────
 *
 * A production MemoryStorage should have:
 *   - TTL-based eviction (remove buckets that haven't been accessed recently)
 *   - Maximum bucket count (prevent unbounded memory growth with many users)
 *
 * We implement a simple LRU-like eviction using a cleanup interval.
 * For production, consider using the `lru-cache` package or similar.
 */

import type { IStorage, BucketKey, BucketState } from "../types/index";
import { StorageUnavailable } from "../errors/index";

// ─────────────────────────────────────────────────────────────────────────────
// § MemoryStorage Options
// ─────────────────────────────────────────────────────────────────────────────

export interface MemoryStorageOptions {
  /**
   * Time-to-live in milliseconds for inactive buckets.
   * Buckets not accessed within this duration are evicted.
   * Default: 5 minutes.
   */
  readonly ttlMs?: number;

  /**
   * How often to run the eviction scan (milliseconds).
   * Set to 0 to disable automatic eviction.
   * Default: 60 seconds.
   */
  readonly evictionIntervalMs?: number;

  /**
   * Maximum number of buckets to store simultaneously.
   * When exceeded, the oldest bucket is evicted.
   * Default: 10,000.
   */
  readonly maxBuckets?: number;
}

// ─────────────────────────────────────────────────────────────────────────────
// § Internal Entry (adds metadata for eviction)
// ─────────────────────────────────────────────────────────────────────────────

interface StorageEntry {
  state: BucketState;
  lastAccessedAt: number; // raw ms, not branded (internal only)
}

// ─────────────────────────────────────────────────────────────────────────────
// § MemoryStorage
// ─────────────────────────────────────────────────────────────────────────────

export class MemoryStorage implements IStorage {
  private readonly store = new Map<BucketKey, StorageEntry>();
  private readonly ttlMs: number;
  private readonly maxBuckets: number;
  private evictionTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: MemoryStorageOptions = {}) {
    this.ttlMs = options.ttlMs ?? 5 * 60 * 1000; // 5 minutes default
    this.maxBuckets = options.maxBuckets ?? 10_000;

    const evictionIntervalMs = options.evictionIntervalMs ?? 60_000;
    if (evictionIntervalMs > 0) {
      this.evictionTimer = setInterval(() => {
        this.evict();
      }, evictionIntervalMs);

      // unref() prevents Node.js from keeping the process alive
      // solely because this timer is running. This is critical for
      // test environments where the process should exit after tests complete.
      if (typeof this.evictionTimer.unref === "function") {
        this.evictionTimer.unref();
      }
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // § IStorage implementation
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Atomically get, transform, and store a bucket state.
   *
   * Atomicity guarantee for MemoryStorage:
   * Node.js runs JavaScript on a single thread. The updater function is
   * synchronous. Therefore, no other JavaScript code can run between
   * reading `current` and calling `this.store.set()`. This is NOT true
   * across multiple Node.js processes.
   *
   * If the updater throws, we catch the error and rethrow as StorageUnavailable
   * so callers get a consistent error type regardless of storage backend.
   */
  async getAndUpdate(
    key: BucketKey,
    updater: (current: BucketState | null) => BucketState,
  ): Promise<BucketState> {
    // We don't actually need async here (Map access is synchronous),
    // but the interface is async so we satisfy it. The critical property
    // is that the updater runs synchronously — no await between read and write.
    try {
      const entry = this.store.get(key);
      const current = entry?.state ?? null;

      // Synchronous: cannot be interleaved with another request.
      const newState = updater(current);

      const now = Date.now();
      // Delete before set so Map iteration order reflects recency (true LRU).
      this.store.delete(key);
      this.store.set(key, { state: newState, lastAccessedAt: now });

      this.enforceMaxBuckets();

      return newState;
    } catch (error) {
      if (error instanceof StorageUnavailable) throw error;
      throw new StorageUnavailable({
        storageType: "memory",
        operation: "getAndUpdate",
        originalError: error,
      });
    }
  }

  async get(key: BucketKey): Promise<BucketState | null> {
    const entry = this.store.get(key);
    if (entry) {
      entry.lastAccessedAt = Date.now();
      // Move to most-recently-used position in Map iteration order.
      this.store.delete(key);
      this.store.set(key, entry);
    }
    return entry?.state ?? null;
  }

  async set(key: BucketKey, state: BucketState): Promise<void> {
    this.store.delete(key);
    this.store.set(key, { state, lastAccessedAt: Date.now() });
    this.enforceMaxBuckets();
  }

  async delete(key: BucketKey): Promise<void> {
    this.store.delete(key);
  }

  // ───────────────────────────────────────────────────────────────────────────
  // § Management Methods (not part of IStorage — implementation-specific)
  // ───────────────────────────────────────────────────────────────────────────

  /** Returns the number of buckets currently stored. */
  get size(): number {
    return this.store.size;
  }

  /** Clear all buckets (useful for tests). */
  clear(): void {
    this.store.clear();
  }

  /** Stop the eviction timer (call during test teardown or app shutdown). */
  destroy(): void {
    if (this.evictionTimer !== null) {
      clearInterval(this.evictionTimer);
      this.evictionTimer = null;
    }
  }

  // ───────────────────────────────────────────────────────────────────────────
  // § Eviction
  // ───────────────────────────────────────────────────────────────────────────

  /**
   * Remove buckets that haven't been accessed within the TTL.
   *
   * Time complexity: O(n) where n is the number of buckets.
   * This is acceptable because we cap n at maxBuckets.
   */
  private evict(): void {
    const cutoff = Date.now() - this.ttlMs;
    for (const [key, entry] of this.store) {
      if (entry.lastAccessedAt < cutoff) {
        this.store.delete(key);
      }
    }
  }

  /**
   * If we've exceeded the bucket limit, remove the oldest entry.
   *
   * Map preserves insertion order, so the first entry is the oldest.
   * We evict ONE at a time (amortized) rather than doing a full scan.
   */
  private enforceMaxBuckets(): void {
    while (this.store.size > this.maxBuckets) {
      // Delete the first (least-recently-used) entry.
      const firstKey = this.store.keys().next().value;
      if (firstKey === undefined) break;
      this.store.delete(firstKey);
    }
  }
}
