import { MemoryStorage } from "../storage/memory-storage";
import { RateLimitService } from "../services/rate-limit-service";
import type { RateLimitLogEntry, SSEEvent } from "../types/index";

// ── SSE event bus ─────────────────────────────────────────────────────────────
type SSEListener = (event: SSEEvent) => void;
const listeners = new Set<SSEListener>();

export const eventBus = {
  subscribe: (fn: SSEListener) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  emit: (event: SSEEvent) => {
    for (const fn of listeners) fn(event);
  },
};

// ── Log store ─────────────────────────────────────────────────────────────────
const MAX_LOG = 200;
const logStore: RateLimitLogEntry[] = [];

export function getLogs(): RateLimitLogEntry[] {
  return [...logStore];
}

function pushLog(entry: RateLimitLogEntry) {
  logStore.push(entry);
  if (logStore.length > MAX_LOG) logStore.shift();
  eventBus.emit({ type: "request-log", payload: entry });
}

// ── Singleton storage + service ───────────────────────────────────────────────
declare global {
  // eslint-disable-next-line no-var
  var __rateLimitStorage: MemoryStorage | undefined;
  // eslint-disable-next-line no-var
  var __rateLimitService: RateLimitService | undefined;
}

function getStorage(): MemoryStorage {
  if (!globalThis.__rateLimitStorage) {
    globalThis.__rateLimitStorage = new MemoryStorage({
      ttlMs: 10 * 60 * 1000,
      evictionIntervalMs: 60_000,
    });
  }
  return globalThis.__rateLimitStorage;
}

export function getService(): RateLimitService {
  if (!globalThis.__rateLimitService) {
    globalThis.__rateLimitService = new RateLimitService({
      storage: getStorage(),
      onStorageError: "open",
      onLog: pushLog,
    });
  }
  return globalThis.__rateLimitService;
}

export function clearStorage(): void {
  globalThis.__rateLimitStorage?.clear();
}
