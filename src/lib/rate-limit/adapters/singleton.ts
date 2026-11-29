import { MemoryStorage } from "../storage/memory-storage";
import { RateLimitService, type FailStrategy } from "../services/rate-limit-service";
import type { RateLimitLogEntry, SSEEvent } from "../types/index";

// ── Global singleton declarations ─────────────────────────────────────────────
type SSEListener = (event: SSEEvent) => void;

declare global {
  var __rateLimitStorage: MemoryStorage | undefined;
  var __rateLimitListeners: Set<SSEListener> | undefined;
  var __rateLimitLogStore: RateLimitLogEntry[] | undefined;
}

// ── SSE event bus (shared on globalThis to survive HMR / route bundle splits) ─
function getListeners(): Set<SSEListener> {
  if (!globalThis.__rateLimitListeners) {
    globalThis.__rateLimitListeners = new Set<SSEListener>();
  }
  return globalThis.__rateLimitListeners;
}

export const eventBus = {
  subscribe: (fn: SSEListener) => {
    const set = getListeners();
    set.add(fn);
    return () => set.delete(fn);
  },
  emit: (event: SSEEvent) => {
    for (const fn of getListeners()) fn(event);
  },
};

// ── Log store ─────────────────────────────────────────────────────────────────
const MAX_LOG = 200;

function getLogStore(): RateLimitLogEntry[] {
  if (!globalThis.__rateLimitLogStore) {
    globalThis.__rateLimitLogStore = [];
  }
  return globalThis.__rateLimitLogStore;
}

export function getLogs(): RateLimitLogEntry[] {
  return [...getLogStore()];
}

function pushLog(entry: RateLimitLogEntry) {
  const store = getLogStore();
  store.push(entry);
  if (store.length > MAX_LOG) store.shift();
  eventBus.emit({ type: "request-log", payload: entry });
}

// ── Singleton storage + service ───────────────────────────────────────────────

function getStorage(): MemoryStorage {
  if (!globalThis.__rateLimitStorage) {
    globalThis.__rateLimitStorage = new MemoryStorage({
      ttlMs: 10 * 60 * 1000,
      evictionIntervalMs: 60_000,
    });
  }
  return globalThis.__rateLimitStorage;
}

export function getService(strategy: FailStrategy = "open"): RateLimitService {
  // RateLimitService is a lightweight stateless wrapper around the global storage.
  // Creating it with the current module's pushLog prevents stale HMR closures.
  return new RateLimitService({
    storage: getStorage(),
    onStorageError: strategy,
    onLog: pushLog,
  });
}

export function clearStorage(): void {
  globalThis.__rateLimitStorage?.clear();
}
