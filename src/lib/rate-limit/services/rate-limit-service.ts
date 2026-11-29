import { TokenBucket } from "../algorithms/token-bucket";
import type { IStorage, BucketKey, BucketConfig, TimestampMs, RateLimitLogEntry } from "../types/index";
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
  private readonly onLog: ((entry: RateLimitLogEntry) => void) | undefined;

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
        userId: userId as import("../types/index").UserId,
        endpoint,
        decision: result.allowed ? "allowed" : "rejected",
        tokensConsumed: result.tokensConsumed,
        tokensRemaining: result.tokensRemaining,
        bucketCapacity: result.state.capacity,
        latencyMs,
        ...(result.allowed ? {} : { retryAfterMs: result.retryAfter }),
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
