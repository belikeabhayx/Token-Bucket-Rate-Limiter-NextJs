# Step-by-Step Construction Guide: Distributed Token Bucket Rate Limiter 🚀

This document is an exhaustive, self-contained blueprint for building this entire **Distributed Token Bucket Rate Limiter** application from scratch.

Every file in the repository is detailed below with its exact code, file location, and role. Following this step-by-step guide sequentially allows anyone to create the project from scratch on a clean system.

---

## 📋 Table of Contents
1. [Prerequisites & System Architecture](#1-prerequisites--system-architecture)
2. [Step 1: Project Setup & Package Dependencies](#step-1-project-setup--package-dependencies)
3. [Step 2: TypeScript & Vitest Configurations](#step-2-typescript--vitest-configurations)
4. [Step 3: Core Domain Types (`src/lib/rate-limit/types/index.ts`)](#step-3-core-domain-types)
5. [Step 4: Custom Error Hierarchy (`src/lib/rate-limit/errors/index.ts`)](#step-4-custom-error-hierarchy)
6. [Step 5: Pure Mathematical Engine (`src/lib/rate-limit/utils/math.ts`)](#step-5-pure-mathematical-engine)
7. [Step 6: In-Memory Storage Engine (`src/lib/rate-limit/storage/memory-storage.ts`)](#step-6-in-memory-storage-engine)
8. [Step 7: Redis Storage Engine with Lua Scripting (`src/lib/rate-limit/storage/redis-storage.ts`)](#step-7-redis-storage-engine-with-lua-scripting)
9. [Step 8: Token Bucket Algorithm Core (`src/lib/rate-limit/algorithms/token-bucket.ts`)](#step-8-token-bucket-algorithm-core)
10. [Step 9: Service Orchestrator (`src/lib/rate-limit/services/rate-limit-service.ts`)](#step-9-service-orchestrator)
11. [Step 10: Config Presets & Singleton Adapters (`src/lib/rate-limit/adapters/`)](#step-10-config-presets--singleton-adapters)
12. [Step 11: Next.js API Routes & SSE Streaming (`src/app/api/`)](#step-11-nextjs-api-routes--sse-streaming)
13. [Step 12: Real-time Telemetry Dashboard UI (`src/app/page.tsx`)](#step-12-real-time-telemetry-dashboard-ui)
14. [Step 13: Unit Testing Suite (`tests/unit/`)](#step-13-unit-testing-suite)
15. [Step 14: Running & Verifying the Application](#step-14-running--verifying-the-application)

---

## 1. Prerequisites & System Architecture

### Theoretical Foundation
The **Token Bucket Algorithm** regulates network traffic by maintaining a bucket of tokens:
* Maximum capacity ($C$) bounds allowed bursts.
* Tokens accumulate at a continuous refill rate ($R$) tokens per second.
* **Lazy Refill Formula**: Rather than running background timers per key, refill is evaluated dynamically when a request arrives:

$$\Delta t = \max(0, \text{now} - \text{lastRefillAt}) / 1000$$

$$\text{tokens}_{\text{new}} = \min(C, \text{tokens}_{\text{current}} + (\Delta t \times R))$$

---

## Step 1: Project Setup & Package Dependencies

### 1.1 Folder Tree
Create the following directory structure:

```
token-bucket/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── demo/route.ts
│   │   │   ├── login/route.ts
│   │   │   ├── rate-limit-status/route.ts
│   │   │   ├── search/route.ts
│   │   │   ├── sse/route.ts
│   │   │   └── upload/route.ts
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   └── page.tsx
│   └── lib/
│       └── rate-limit/
│           ├── adapters/
│           │   ├── config-presets.ts
│           │   └── singleton.ts
│           ├── algorithms/
│           │   └── token-bucket.ts
│           ├── errors/
│           │   └── index.ts
│           ├── services/
│           │   └── rate-limit-service.ts
│           ├── storage/
│           │   ├── memory-storage.ts
│           │   └── redis-storage.ts
│           ├── types/
│           │   └── index.ts
│           └── utils/
│               └── math.ts
└── tests/
    └── unit/
        ├── math.test.ts
        └── token-bucket.test.ts
```

### 1.2 `package.json`
Create `package.json` at the project root:

```json
{
  "name": "token-bucket",
  "version": "0.1.0",
  "private": true,
  "scripts": {
    "dev": "next dev",
    "build": "next build",
    "start": "next start",
    "lint": "eslint",
    "test": "vitest run",
    "test:watch": "vitest",
    "test:ui": "vitest --ui"
  },
  "dependencies": {
    "ioredis": "^5.11.1",
    "next": "16.2.10",
    "react": "19.2.4",
    "react-dom": "19.2.4",
    "zod": "^4.4.3"
  },
  "devDependencies": {
    "@tailwindcss/postcss": "^4",
    "@types/ioredis": "^4.28.10",
    "@types/node": "^20",
    "@types/react": "^19",
    "@types/react-dom": "^19",
    "@vitest/ui": "^4.1.9",
    "eslint": "^9",
    "eslint-config-next": "16.2.10",
    "tailwindcss": "^4",
    "typescript": "^5",
    "vitest": "^4.1.9"
  }
}
```

---

## Step 2: TypeScript & Vitest Configurations

### 2.1 `vitest.config.ts`
Create `vitest.config.ts` in the root:

```typescript
import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
```

### 2.2 `tsconfig.json`
Create `tsconfig.json` in the root:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["dom", "dom.iterable", "esnext"],
    "allowJs": true,
    "skipLibCheck": true,
    "strict": true,
    "noEmit": true,
    "esModuleInterop": true,
    "module": "esnext",
    "moduleResolution": "bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "jsx": "preserve",
    "incremental": true,
    "plugins": [
      {
        "name": "next"
      }
    ],
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["next-env.d.ts", "**/*.ts", "**/*.tsx", ".next/types/**/*.ts"],
  "exclude": ["node_modules"]
}
```

---

## Step 3: Core Domain Types

Create `src/lib/rate-limit/types/index.ts`:

```typescript
type Brand<T, B extends string> = T & { readonly __brand: B };

export type BucketKey = Brand<string, "BucketKey">;
export type TimestampMs = Brand<number, "TimestampMs">;
export type DurationMs = Brand<number, "DurationMs">;
export type UserId = Brand<string, "UserId">;

export const BucketKey = {
  create: (value: string): BucketKey => value as BucketKey,
  compose: (userId: string, endpoint: string): BucketKey =>
    `token-bucket:${userId}:${endpoint}` as BucketKey,
} as const;

export const TimestampMs = {
  now: (): TimestampMs => Date.now() as TimestampMs,
  from: (ms: number): TimestampMs => ms as TimestampMs,
} as const;

export const DurationMs = {
  from: (ms: number): DurationMs => ms as DurationMs,
  fromSeconds: (s: number): DurationMs => (s * 1000) as DurationMs,
} as const;

export const UserId = {
  from: (value: string): UserId => value as UserId,
  anonymous: (): UserId => "anonymous" as UserId,
} as const;

export interface BucketState {
  readonly tokens: number;
  readonly capacity: number;
  readonly refillRate: number; // tokens per second
  readonly lastRefillAt: TimestampMs;
}

export interface BucketConfig {
  readonly capacity: number;
  readonly refillRate: number; // tokens per second
  readonly initialTokens?: number;
}

export interface ConsumeRequest {
  readonly key: BucketKey;
  readonly tokens: number;
  readonly config: BucketConfig;
  readonly now: TimestampMs;
}

export type ConsumeResult =
  | {
      readonly allowed: true;
      readonly state: BucketState;
      readonly tokensConsumed: number;
      readonly tokensRemaining: number;
    }
  | {
      readonly allowed: false;
      readonly state: BucketState;
      readonly tokensConsumed: 0;
      readonly tokensRemaining: number;
      readonly retryAfter: DurationMs;
      readonly resetAt: TimestampMs;
    };

export interface PeekResult {
  readonly state: BucketState;
  readonly availableTokens: number;
  readonly fullAt: TimestampMs;
  readonly timeToFull: DurationMs;
}

export interface IStorage {
  getAndUpdate(
    key: BucketKey,
    updater: (current: BucketState | null) => BucketState,
  ): Promise<BucketState>;
  get(key: BucketKey): Promise<BucketState | null>;
  set(key: BucketKey, state: BucketState): Promise<void>;
  delete(key: BucketKey): Promise<void>;
}

export interface ITokenBucket {
  consume(request: ConsumeRequest): Promise<ConsumeResult>;
  peek(key: BucketKey, config: BucketConfig, now: TimestampMs): Promise<PeekResult>;
  reset(key: BucketKey, config: BucketConfig, now: TimestampMs): Promise<BucketState>;
}

export interface RateLimitLogEntry {
  readonly timestamp: TimestampMs;
  readonly userId: UserId;
  readonly endpoint: string;
  readonly decision: "allowed" | "rejected";
  readonly tokensConsumed: number;
  readonly tokensRemaining: number;
  readonly bucketCapacity: number;
  readonly latencyMs: number;
  readonly retryAfterMs?: number;
}

export type SSEEvent =
  | { readonly type: "bucket-update"; readonly payload: BucketState & { key: BucketKey } }
  | { readonly type: "request-log"; readonly payload: RateLimitLogEntry }
  | { readonly type: "connected"; readonly payload: { timestamp: TimestampMs } };
```

---

## Step 4: Custom Error Hierarchy

Create `src/lib/rate-limit/errors/index.ts`:

```typescript
import type { BucketKey, DurationMs, TimestampMs } from "../types/index";

export abstract class RateLimitError<
  TContext extends object = Record<string, unknown>,
> extends Error {
  abstract readonly code: string;

  constructor(
    message: string,
    public readonly context: TContext,
  ) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = new.target.name;
  }
}

export interface RateLimitExceededContext {
  readonly key: BucketKey;
  readonly tokensRequested: number;
  readonly tokensAvailable: number;
  readonly retryAfter: DurationMs;
  readonly resetAt: TimestampMs;
}

export class RateLimitExceeded extends RateLimitError<RateLimitExceededContext> {
  readonly code = "RATE_LIMIT_EXCEEDED" as const;

  constructor(context: RateLimitExceededContext) {
    super(
      `Rate limit exceeded for bucket "${context.key}". Requested ${context.tokensRequested} tokens, available: ${context.tokensAvailable}. Retry after ${context.retryAfter}ms.`,
      context,
    );
  }
}

export interface StorageUnavailableContext {
  readonly storageType: "memory" | "redis";
  readonly operation: "get" | "set" | "delete" | "getAndUpdate";
  readonly originalError: unknown;
}

export class StorageUnavailable extends RateLimitError<StorageUnavailableContext> {
  readonly code = "STORAGE_UNAVAILABLE" as const;

  constructor(context: StorageUnavailableContext) {
    super(
      `Storage backend (${context.storageType}) unavailable during ${context.operation} operation.`,
      context,
    );
  }
}

export interface InvalidConfigurationContext {
  readonly field: string;
  readonly value: unknown;
  readonly reason: string;
}

export class InvalidConfiguration extends RateLimitError<InvalidConfigurationContext> {
  readonly code = "INVALID_CONFIGURATION" as const;

  constructor(context: InvalidConfigurationContext) {
    super(
      `Invalid rate limit configuration: field "${context.field}" has value ${JSON.stringify(context.value)} — ${context.reason}`,
      context,
    );
  }
}

export function isRateLimitError(error: unknown): error is RateLimitError {
  return error instanceof RateLimitError;
}
```

---

## Step 5: Pure Mathematical Engine

Create `src/lib/rate-limit/utils/math.ts`:

```typescript
import type { BucketState, BucketConfig, DurationMs, TimestampMs } from "../types/index";
import { DurationMs as DurationMsHelper } from "../types/index";
import { InvalidConfiguration } from "../errors/index";

export function computeAccruedTokens(
  now: TimestampMs,
  lastRefillAt: TimestampMs,
  refillRate: number,
): number {
  const elapsedMs = Math.max(0, now - lastRefillAt);
  const elapsedSeconds = elapsedMs / 1000;
  return elapsedSeconds * refillRate;
}

export function applyRefill(state: BucketState, now: TimestampMs): BucketState {
  const accrued = computeAccruedTokens(now, state.lastRefillAt, state.refillRate);
  const newTokens = Math.min(state.capacity, state.tokens + accrued);

  return {
    ...state,
    tokens: newTokens,
    lastRefillAt: now,
  };
}

export type ConsumeOutcome =
  | { readonly success: true; readonly newState: BucketState; readonly tokensConsumed: number }
  | {
      readonly success: false;
      readonly currentState: BucketState;
      readonly retryAfterMs: number;
    };

export function tryConsume(state: BucketState, tokensRequested: number): ConsumeOutcome {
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

  const deficit = tokensRequested - state.tokens;
  const retryAfterMs = computeRetryAfterMs(deficit, state.refillRate);

  return {
    success: false,
    currentState: state,
    retryAfterMs,
  };
}

export function computeRetryAfterMs(deficit: number, refillRate: number): number {
  if (refillRate <= 0) {
    return Number.MAX_SAFE_INTEGER;
  }
  return Math.ceil((deficit / refillRate) * 1000);
}

export function computeFullAt(state: BucketState, now: TimestampMs): TimestampMs {
  const deficit = state.capacity - state.tokens;
  if (deficit <= 0) return now;
  const msUntilFull = computeRetryAfterMs(deficit, state.refillRate);
  return (now + msUntilFull) as TimestampMs;
}

export function computeTimeToFull(state: BucketState, now: TimestampMs): DurationMs {
  const fullAt = computeFullAt(state, now);
  return DurationMsHelper.from(Math.max(0, fullAt - now));
}

export function createInitialState(config: BucketConfig, now: TimestampMs): BucketState {
  return {
    tokens: config.initialTokens ?? config.capacity,
    capacity: config.capacity,
    refillRate: config.refillRate,
    lastRefillAt: now,
  };
}

export function validateConfig(config: BucketConfig): void {
  if (config.capacity <= 0) {
    throw new InvalidConfiguration({
      field: "capacity",
      value: config.capacity,
      reason: "must be a positive number",
    });
  }

  if (config.refillRate < 0) {
    throw new InvalidConfiguration({
      field: "refillRate",
      value: config.refillRate,
      reason: "must be >= 0",
    });
  }
}
```

---

## Step 6: In-Memory Storage Engine

Create `src/lib/rate-limit/storage/memory-storage.ts`:

```typescript
import type { IStorage, BucketKey, BucketState } from "../types/index";
import { StorageUnavailable } from "../errors/index";

export interface MemoryStorageOptions {
  readonly ttlMs?: number;
  readonly evictionIntervalMs?: number;
  readonly maxBuckets?: number;
}

interface StorageEntry {
  state: BucketState;
  lastAccessedAt: number;
}

export class MemoryStorage implements IStorage {
  private readonly store = new Map<BucketKey, StorageEntry>();
  private readonly ttlMs: number;
  private readonly maxBuckets: number;
  private evictionTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: MemoryStorageOptions = {}) {
    this.ttlMs = options.ttlMs ?? 5 * 60 * 1000;
    this.maxBuckets = options.maxBuckets ?? 10_000;

    const evictionIntervalMs = options.evictionIntervalMs ?? 60_000;
    if (evictionIntervalMs > 0) {
      this.evictionTimer = setInterval(() => {
        this.evict();
      }, evictionIntervalMs);

      if (typeof this.evictionTimer.unref === "function") {
        this.evictionTimer.unref();
      }
    }
  }

  async getAndUpdate(
    key: BucketKey,
    updater: (current: BucketState | null) => BucketState,
  ): Promise<BucketState> {
    try {
      const entry = this.store.get(key);
      const current = entry?.state ?? null;
      const newState = updater(current);
      const now = Date.now();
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
    }
    return entry?.state ?? null;
  }

  async set(key: BucketKey, state: BucketState): Promise<void> {
    this.store.set(key, { state, lastAccessedAt: Date.now() });
    this.enforceMaxBuckets();
  }

  async delete(key: BucketKey): Promise<void> {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  private evict(): void {
    const cutoff = Date.now() - this.ttlMs;
    for (const [key, entry] of this.store) {
      if (entry.lastAccessedAt < cutoff) {
        this.store.delete(key);
      }
    }
  }

  private enforceMaxBuckets(): void {
    if (this.store.size > this.maxBuckets) {
      const firstKey = this.store.keys().next().value;
      if (firstKey !== undefined) {
        this.store.delete(firstKey);
      }
    }
  }
}
```

---

## Step 7: Redis Storage Engine with Lua Scripting

Create `src/lib/rate-limit/storage/redis-storage.ts`:

```typescript
import type { Redis } from "ioredis";
import type { IStorage, BucketKey, BucketState } from "../types/index";
import { StorageUnavailable } from "../errors/index";

const TOKEN_BUCKET_GETANDUPDATE_SCRIPT = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local capacity = tonumber(ARGV[2])
local refillRate = tonumber(ARGV[3])
local initialTokens = tonumber(ARGV[4])
local ttlMs = tonumber(ARGV[5])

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

  tokens = tonumber(fields['tokens'])
  lastRefillAt = tonumber(fields['lastRefillAt'])

  local elapsed = math.max(0, (now - lastRefillAt)) / 1000.0
  local accrued = elapsed * refillRate
  tokens = math.min(capacity, tokens + accrued)
end

redis.call('HSET', key,
  'tokens',       tostring(tokens),
  'capacity',     tostring(capacity),
  'refillRate',   tostring(refillRate),
  'lastRefillAt', tostring(now)
)

redis.call('PEXPIRE', key, ttlMs)
return { tostring(tokens), tostring(capacity), tostring(refillRate), tostring(now) }
`;

function parseScriptResult(result: unknown[]): BucketState {
  const [tokensStr, capacityStr, refillRateStr, lastRefillAtStr] = result;

  if (
    typeof tokensStr !== "string" ||
    typeof capacityStr !== "string" ||
    typeof refillRateStr !== "string" ||
    typeof lastRefillAtStr !== "string"
  ) {
    throw new Error(`Invalid Lua script result: expected 4 strings, got ${JSON.stringify(result)}`);
  }

  return {
    tokens: parseFloat(tokensStr),
    capacity: parseFloat(capacityStr),
    refillRate: parseFloat(refillRateStr),
    lastRefillAt: parseInt(lastRefillAtStr, 10) as import("../types/index").TimestampMs,
  };
}

export class RedisStorage implements IStorage {
  private readonly ttlMs: number;

  constructor(
    private readonly redis: Redis,
    ttlMs: number = 3600000,
  ) {
    this.ttlMs = ttlMs;
  }

  async getAndUpdate(
    key: BucketKey,
    updater: (current: BucketState | null) => BucketState,
  ): Promise<BucketState> {
    const defaultState = updater(null);

    try {
      const result = (await this.redis.eval(
        TOKEN_BUCKET_GETANDUPDATE_SCRIPT,
        1,
        key,
        Date.now().toString(),
        defaultState.capacity.toString(),
        defaultState.refillRate.toString(),
        defaultState.tokens.toString(),
        this.ttlMs.toString(),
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
}
```

---

## Step 8: Token Bucket Algorithm Core

Create `src/lib/rate-limit/algorithms/token-bucket.ts`:

```typescript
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
} from "../utils/math";

export class TokenBucket implements ITokenBucket {
  constructor(private readonly storage: IStorage) {}

  async consume(request: ConsumeRequest): Promise<ConsumeResult> {
    const { key, tokens: tokensRequested, config, now } = request;
    let outcome: ReturnType<typeof tryConsume> | null = null;

    const newState = await this.storage.getAndUpdate(key, (current) => {
      const rawState = current ?? createInitialState(config, now);
      const refilledState = applyRefill(rawState, now);
      outcome = tryConsume(refilledState, tokensRequested);

      if (outcome.success) {
        return outcome.newState;
      } else {
        return refilledState;
      }
    });

    const resolvedOutcome = outcome as ReturnType<typeof tryConsume>;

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

  async reset(key: BucketKey, config: BucketConfig, now: TimestampMs): Promise<BucketState> {
    const initialState = createInitialState(config, now);
    await this.storage.set(key, initialState);
    return initialState;
  }
}
```

---

## Step 9: Service Orchestrator

Create `src/lib/rate-limit/services/rate-limit-service.ts`:

```typescript
import { TokenBucket } from "../algorithms/token-bucket";
import type { IStorage, BucketKey, BucketConfig, TimestampMs, RateLimitLogEntry, UserId } from "../types/index";
import { TimestampMs as TSHelper } from "../types/index";
import { StorageUnavailable } from "../errors/index";

export type FailStrategy = "open" | "closed";

export interface RateLimitServiceOptions {
  storage: IStorage;
  onStorageError?: FailStrategy;
  onLog?: (entry: RateLimitLogEntry) => void;
}

export interface ServiceConsumeResult {
  allowed: boolean;
  tokensRemaining: number;
  tokensConsumed: number;
  retryAfterMs?: number;
  resetAt?: TimestampMs;
  capacity: number;
  latencyMs: number;
  failedOpen?: boolean;
}

export interface ServiceConsumeRequest {
  key: BucketKey;
  tokens: number;
  config: BucketConfig;
  now?: TimestampMs;
}

export class RateLimitService {
  private readonly bucket: TokenBucket;
  private readonly strategy: FailStrategy;
  private readonly onLog?: (entry: RateLimitLogEntry) => void;

  constructor({ storage, onStorageError = "open", onLog }: RateLimitServiceOptions) {
    this.bucket = new TokenBucket(storage);
    this.strategy = onStorageError;
    this.onLog = onLog;
  }

  async consume(userId: string, endpoint: string, request: ServiceConsumeRequest): Promise<ServiceConsumeResult> {
    const startMs = performance.now();
    const now = request.now ?? TSHelper.now();

    try {
      const result = await this.bucket.consume({ ...request, now });
      const latencyMs = performance.now() - startMs;

      const logEntry: RateLimitLogEntry = {
        timestamp: now,
        userId: userId as UserId,
        endpoint,
        decision: result.allowed ? "allowed" : "rejected",
        tokensConsumed: result.tokensConsumed,
        tokensRemaining: result.tokensRemaining,
        bucketCapacity: result.state.capacity,
        latencyMs,
        retryAfterMs: result.allowed ? undefined : result.retryAfter,
      };
      this.onLog?.(logEntry);

      if (result.allowed) {
        return { allowed: true, tokensRemaining: result.tokensRemaining, tokensConsumed: result.tokensConsumed, capacity: result.state.capacity, latencyMs };
      }
      return { allowed: false, tokensRemaining: result.tokensRemaining, tokensConsumed: 0, retryAfterMs: result.retryAfter, resetAt: result.resetAt, capacity: result.state.capacity, latencyMs };
    } catch (err) {
      const latencyMs = performance.now() - startMs;
      if (err instanceof StorageUnavailable) {
        if (this.strategy === "open") {
          return { allowed: true, tokensRemaining: request.config.capacity, tokensConsumed: request.tokens, capacity: request.config.capacity, latencyMs, failedOpen: true };
        }
        return { allowed: false, tokensRemaining: 0, tokensConsumed: 0, capacity: request.config.capacity, latencyMs, retryAfterMs: 5000 };
      }
      throw err;
    }
  }

  async peek(key: BucketKey, config: BucketConfig, now?: TimestampMs) {
    return this.bucket.peek(key, config, now ?? TSHelper.now());
  }

  async reset(key: BucketKey, config: BucketConfig, now?: TimestampMs) {
    return this.bucket.reset(key, config, now ?? TSHelper.now());
  }
}
```

---

## Step 10: Config Presets & Singleton Adapters

### 10.1 `src/lib/rate-limit/adapters/config-presets.ts`
```typescript
import type { BucketConfig } from "../types/index";

export const ENDPOINT_CONFIGS: Record<string, BucketConfig> = {
  demo: { capacity: 10, refillRate: 2 },
  login: { capacity: 5, refillRate: 1 / 60 },
  search: { capacity: 20, refillRate: 5 },
  upload: { capacity: 2, refillRate: 1 / 3600 },
} as const;

export function buildHeaders(params: {
  capacity: number;
  remaining: number;
  resetAt?: number;
  retryAfterMs?: number;
}): Record<string, string> {
  const headers: Record<string, string> = {
    "X-RateLimit-Limit": String(params.capacity),
    "X-RateLimit-Remaining": String(Math.max(0, Math.floor(params.remaining))),
    "X-RateLimit-Reset": String(
      params.resetAt ? Math.ceil(params.resetAt / 1000) : Math.ceil(Date.now() / 1000),
    ),
  };
  if (params.retryAfterMs !== undefined) {
    headers["Retry-After"] = String(Math.ceil(params.retryAfterMs / 1000));
  }
  return headers;
}
```

### 10.2 `src/lib/rate-limit/adapters/singleton.ts`
```typescript
import { MemoryStorage } from "../storage/memory-storage";
import { RateLimitService } from "../services/rate-limit-service";
import type { RateLimitLogEntry, SSEEvent } from "../types/index";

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

const logStore: RateLimitLogEntry[] = [];

export function getLogs(): RateLimitLogEntry[] {
  return [...logStore];
}

function pushLog(entry: RateLimitLogEntry) {
  logStore.push(entry);
  if (logStore.length > 200) logStore.shift();
  eventBus.emit({ type: "request-log", payload: entry });
}

declare global {
  var __rateLimitStorage: MemoryStorage | undefined;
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
```

---

## Step 11: Next.js API Routes & SSE Streaming

### 11.1 Demo Route (`src/app/api/demo/route.ts`)
```typescript
import { NextRequest, NextResponse } from "next/server";
import { getService } from "@/lib/rate-limit/adapters/singleton";
import { ENDPOINT_CONFIGS, buildHeaders } from "@/lib/rate-limit/adapters/config-presets";
import { BucketKey } from "@/lib/rate-limit/types";

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user") ?? "anonymous";
  const config = ENDPOINT_CONFIGS["demo"]!;
  const key = BucketKey.compose(userId, "demo");
  const service = getService();

  const result = await service.consume(userId, "demo", { key, tokens: 1, config });
  const headers = buildHeaders({
    capacity: result.capacity,
    remaining: result.tokensRemaining,
    retryAfterMs: result.retryAfterMs,
    resetAt: result.resetAt,
  });

  if (!result.allowed) {
    return NextResponse.json(
      { error: "Too Many Requests", retryAfterMs: result.retryAfterMs },
      { status: 429, headers },
    );
  }

  return NextResponse.json(
    { message: "Demo endpoint response", userId, tokensRemaining: result.tokensRemaining },
    { status: 200, headers },
  );
}
```

### 11.2 Rate Limit Status Route (`src/app/api/rate-limit-status/route.ts`)
```typescript
import { NextRequest, NextResponse } from "next/server";
import { getService, clearStorage } from "@/lib/rate-limit/adapters/singleton";
import { ENDPOINT_CONFIGS } from "@/lib/rate-limit/adapters/config-presets";
import { BucketKey } from "@/lib/rate-limit/types";

export async function GET(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user") ?? "anonymous";
  const endpoint = req.nextUrl.searchParams.get("endpoint") ?? "demo";
  const config = ENDPOINT_CONFIGS[endpoint] ?? ENDPOINT_CONFIGS["demo"]!;
  const key = BucketKey.compose(userId, endpoint);
  const service = getService();

  const peek = await service.peek(key, config);

  return NextResponse.json({
    userId,
    endpoint,
    tokens: peek.availableTokens,
    capacity: peek.state.capacity,
    refillRate: peek.state.refillRate,
    lastRefillAt: peek.state.lastRefillAt,
    fullAt: peek.fullAt,
    timeToFullMs: peek.timeToFull,
  });
}

export async function DELETE(req: NextRequest) {
  const userId = req.nextUrl.searchParams.get("user") ?? "anonymous";
  const endpoint = req.nextUrl.searchParams.get("endpoint") ?? "demo";
  const config = ENDPOINT_CONFIGS[endpoint] ?? ENDPOINT_CONFIGS["demo"]!;

  if (userId === "__all__") {
    clearStorage();
    return NextResponse.json({ message: "All buckets cleared" });
  }

  const key = BucketKey.compose(userId, endpoint);
  const service = getService();
  const state = await service.reset(key, config);

  return NextResponse.json({ message: "Bucket reset", state });
}
```

### 11.3 SSE Streaming Route (`src/app/api/sse/route.ts`)
```typescript
import { NextRequest } from "next/server";
import { eventBus } from "@/lib/rate-limit/adapters/singleton";
import type { SSEEvent } from "@/lib/rate-limit/types";
import { TimestampMs } from "@/lib/rate-limit/types";

export async function GET(_req: NextRequest) {
  const encoder = new TextEncoder();

  function formatEvent(event: SSEEvent): Uint8Array {
    return encoder.encode(`data: ${JSON.stringify(event)}\n\n`);
  }

  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(
        formatEvent({
          type: "connected",
          payload: { timestamp: TimestampMs.now() },
        }),
      );

      const unsub = eventBus.subscribe((event) => {
        try {
          controller.enqueue(formatEvent(event));
        } catch {
          unsub();
        }
      });

      const keepAlive = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(keepAlive);
          unsub();
        }
      }, 15_000);

      return () => {
        clearInterval(keepAlive);
        unsub();
      };
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
```

---

## Step 12: Real-time Telemetry Dashboard UI

Create `src/app/page.tsx`:

```tsx
"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import type { SSEEvent, RateLimitLogEntry } from "@/lib/rate-limit/types";

const USERS = ["alice", "bob", "charlie", "anonymous"] as const;
type User = (typeof USERS)[number];

const ENDPOINTS = ["demo", "login", "search", "upload"] as const;
type Endpoint = (typeof ENDPOINTS)[number];

const ENDPOINT_CONFIG: Record<Endpoint, { capacity: number; refillRate: number; method: string }> = {
  demo: { capacity: 10, refillRate: 2, method: "GET" },
  login: { capacity: 5, refillRate: 1 / 60, method: "POST" },
  search: { capacity: 20, refillRate: 5, method: "GET" },
  upload: { capacity: 2, refillRate: 1 / 3600, method: "POST" },
};

interface BucketStatus {
  tokens: number;
  capacity: number;
  refillRate: number;
  lastRefillAt: number;
  fullAt: number;
  timeToFullMs: number;
}

interface RequestRecord {
  id: string;
  timestamp: number;
  userId: string;
  endpoint: string;
  allowed: boolean;
  tokensRemaining: number;
  latencyMs: number;
  retryAfterMs?: number;
}

export default function Dashboard() {
  const [user, setUser] = useState<User>("alice");
  const [endpoint, setEndpoint] = useState<Endpoint>("demo");
  const [status, setStatus] = useState<BucketStatus | null>(null);
  const [log, setLog] = useState<RequestRecord[]>([]);
  const [connected, setConnected] = useState(false);
  const [capacity] = useState(10);
  const [refillRate] = useState(2);
  const [isSpamming, setIsSpamming] = useState(false);
  const [stats, setStats] = useState({ allowed: 0, rejected: 0, totalLatency: 0, count: 0 });
  const [animatingTokens, setAnimatingTokens] = useState(false);
  const [lastDecision, setLastDecision] = useState<"allowed" | "rejected" | null>(null);

  const spamRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const es = new EventSource("/api/sse");
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.onmessage = (e: MessageEvent<string>) => {
      const event = JSON.parse(e.data) as SSEEvent;
      if (event.type === "request-log") {
        const entry = event.payload as RateLimitLogEntry;
        if (entry.endpoint !== endpoint || String(entry.userId) !== user) return;
        const rec: RequestRecord = {
          id: `${entry.timestamp}-${Math.random()}`,
          timestamp: entry.timestamp,
          userId: String(entry.userId),
          endpoint: entry.endpoint,
          allowed: entry.decision === "allowed",
          tokensRemaining: entry.tokensRemaining,
          latencyMs: entry.latencyMs,
          retryAfterMs: entry.retryAfterMs,
        };
        setLog(prev => [rec, ...prev].slice(0, 50));
        setStats(prev => ({
          allowed: prev.allowed + (entry.decision === "allowed" ? 1 : 0),
          rejected: prev.rejected + (entry.decision === "rejected" ? 1 : 0),
          totalLatency: prev.totalLatency + entry.latencyMs,
          count: prev.count + 1,
        }));
        setLastDecision(entry.decision);
        setAnimatingTokens(true);
        setTimeout(() => setAnimatingTokens(false), 600);
      }
    };
    return () => es.close();
  }, [user, endpoint]);

  const pollStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/rate-limit-status?user=${user}&endpoint=${endpoint}`);
      if (res.ok) setStatus(await res.json() as BucketStatus);
    } catch { /* ignore */ }
  }, [user, endpoint]);

  useEffect(() => {
    void pollStatus();
    pollRef.current = setInterval(() => { void pollStatus(); }, 500);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [pollStatus]);

  const sendRequests = useCallback(async (count: number) => {
    const method = ENDPOINT_CONFIG[endpoint]?.method ?? "GET";
    const url = `/api/${endpoint}?user=${user}`;
    const reqs = Array.from({ length: count }, () =>
      fetch(url, { method }).catch(() => null)
    );
    await Promise.all(reqs);
    await pollStatus();
  }, [user, endpoint, pollStatus]);

  const startSpam = useCallback(() => {
    if (isSpamming) return;
    setIsSpamming(true);
    const fire = () => {
      void sendRequests(1);
      spamRef.current = setTimeout(fire, 200);
    };
    fire();
  }, [isSpamming, sendRequests]);

  const stopSpam = useCallback(() => {
    setIsSpamming(false);
    if (spamRef.current) clearTimeout(spamRef.current);
  }, []);

  const resetBucket = useCallback(async () => {
    await fetch(`/api/rate-limit-status?user=${user}&endpoint=${endpoint}`, { method: "DELETE" });
    setLog([]);
    setStats({ allowed: 0, rejected: 0, totalLatency: 0, count: 0 });
    setLastDecision(null);
    await pollStatus();
  }, [user, endpoint, pollStatus]);

  const tokens = status?.tokens ?? capacity;
  const cap = status?.capacity ?? capacity;
  const fillPct = Math.max(0, Math.min(100, (tokens / cap) * 100));

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 font-sans p-8">
      <header className="max-w-7xl mx-auto flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold">Token Bucket Rate Limiter Dashboard</h1>
        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${connected ? "bg-emerald-900 text-emerald-300" : "bg-red-900 text-red-300"}`}>
          {connected ? "SSE Stream Connected" : "Disconnected"}
        </span>
      </header>

      <main className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="bg-gray-900 p-6 rounded-2xl border border-gray-800">
          <h2 className="text-lg font-semibold mb-4 text-violet-400">Context & Controls</h2>
          <div className="flex gap-2 mb-4">
            {USERS.map(u => (
              <button key={u} onClick={() => setUser(u)} className={`px-3 py-1 rounded ${user === u ? "bg-violet-600 text-white" : "bg-gray-800 text-gray-400"}`}>{u}</button>
            ))}
          </div>
          <div className="flex gap-2 mb-6">
            {ENDPOINTS.map(ep => (
              <button key={ep} onClick={() => setEndpoint(ep)} className={`px-3 py-1 rounded ${endpoint === ep ? "bg-blue-600 text-white" : "bg-gray-800 text-gray-400"}`}>{ep}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button onClick={() => sendRequests(1)} className="py-2 bg-emerald-600 rounded font-semibold hover:bg-emerald-500">Send 1 Request</button>
            <button onClick={() => sendRequests(5)} className="py-2 bg-blue-600 rounded font-semibold hover:bg-blue-500">Send Burst 5</button>
            {!isSpamming ? (
              <button onClick={startSpam} className="py-2 bg-amber-600 rounded font-semibold hover:bg-amber-500">Start Auto-Spam</button>
            ) : (
              <button onClick={stopSpam} className="py-2 bg-red-600 rounded font-semibold hover:bg-red-500">Stop Spam</button>
            )}
            <button onClick={resetBucket} className="py-2 bg-gray-700 rounded font-semibold hover:bg-gray-600">Reset Bucket</button>
          </div>
        </div>

        <div className="bg-gray-900 p-6 rounded-2xl border border-gray-800">
          <h2 className="text-lg font-semibold mb-4 text-emerald-400">Bucket State Visualizer</h2>
          <div className="text-center my-6">
            <div className="text-4xl font-extrabold font-mono text-emerald-400">{tokens.toFixed(2)} / {cap}</div>
            <div className="text-xs text-gray-500 mt-1">Tokens Remaining ({fillPct.toFixed(1)}% full)</div>
          </div>
          <div className="w-full bg-gray-800 h-4 rounded-full overflow-hidden">
            <div className="bg-emerald-500 h-full transition-all duration-300" style={{ width: `${fillPct}%` }} />
          </div>
        </div>

        <div className="bg-gray-900 p-6 rounded-2xl border border-gray-800">
          <h2 className="text-lg font-semibold mb-4 text-sky-400">Live Request Log</h2>
          <div className="space-y-2 max-h-80 overflow-y-auto pr-2">
            {log.map(rec => (
              <div key={rec.id} className={`p-2 rounded text-xs flex justify-between font-mono ${rec.allowed ? "bg-emerald-950 text-emerald-300" : "bg-red-950 text-red-300"}`}>
                <span>[{rec.allowed ? "ALLOWED" : "REJECTED"}] /{rec.endpoint}</span>
                <span>{rec.tokensRemaining.toFixed(1)} tokens left</span>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
```

---

## Step 13: Unit Testing Suite

### 13.1 `tests/unit/math.test.ts`
Create `tests/unit/math.test.ts`:

```typescript
import { describe, it, expect } from "vitest";
import { computeAccruedTokens, applyRefill, tryConsume } from "../../src/lib/rate-limit/utils/math";
import { TimestampMs } from "../../src/lib/rate-limit/types/index";

describe("Token Bucket Pure Math", () => {
  it("calculates lazy accrued tokens correctly", () => {
    const t1 = TimestampMs.from(1000);
    const t2 = TimestampMs.from(3000);
    const refillRate = 5;
    const accrued = computeAccruedTokens(t2, t1, refillRate);
    expect(accrued).toBe(10);
  });

  it("caps refilled tokens at max capacity", () => {
    const state = {
      tokens: 2,
      capacity: 10,
      refillRate: 5,
      lastRefillAt: TimestampMs.from(1000),
    };
    const now = TimestampMs.from(10000);
    const updated = applyRefill(state, now);
    expect(updated.tokens).toBe(10);
  });

  it("handles tryConsume correctly", () => {
    const state = {
      tokens: 3,
      capacity: 10,
      refillRate: 1,
      lastRefillAt: TimestampMs.from(1000),
    };
    const ok = tryConsume(state, 2);
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.newState.tokens).toBe(1);

    const fail = tryConsume(state, 5);
    expect(fail.success).toBe(false);
  });
});
```

### 13.2 `tests/unit/token-bucket.test.ts`
Create `tests/unit/token-bucket.test.ts`:

```typescript
import { describe, it, expect, beforeEach } from "vitest";
import { MemoryStorage } from "../../src/lib/rate-limit/storage/memory-storage";
import { TokenBucket } from "../../src/lib/rate-limit/algorithms/token-bucket";
import { BucketKey, TimestampMs } from "../../src/lib/rate-limit/types/index";

describe("TokenBucket Class Logic", () => {
  let storage: MemoryStorage;
  let bucket: TokenBucket;

  beforeEach(() => {
    storage = new MemoryStorage();
    bucket = new TokenBucket(storage);
  });

  it("allows sequential requests within capacity", async () => {
    const key = BucketKey.create("test:user1");
    const config = { capacity: 3, refillRate: 1 };
    const now = TimestampMs.from(1000);

    const r1 = await bucket.consume({ key, tokens: 1, config, now });
    expect(r1.allowed).toBe(true);
    expect(r1.tokensRemaining).toBe(2);

    const r2 = await bucket.consume({ key, tokens: 1, config, now });
    expect(r2.allowed).toBe(true);
    expect(r2.tokensRemaining).toBe(1);

    const r3 = await bucket.consume({ key, tokens: 1, config, now });
    expect(r3.allowed).toBe(true);
    expect(r3.tokensRemaining).toBe(0);

    const r4 = await bucket.consume({ key, tokens: 1, config, now });
    expect(r4.allowed).toBe(false);
  });
});
```

---

## Step 14: Running & Verifying the Application

### 1. Execute Unit Test Suite
Run Vitest to verify all algorithm edge-cases:
```bash
npm run test
```

### 2. Launch Development Server
```bash
npm run dev
```

Navigate to `http://localhost:3000` to interact with your real-time visual dashboard! 🚀
