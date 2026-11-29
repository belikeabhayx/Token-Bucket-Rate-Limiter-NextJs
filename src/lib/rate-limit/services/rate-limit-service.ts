import { TokenBucket } from "../algorithms/token-bucket";
import type { IStorage, BucketKey, BucketConfig, TimestampMs, RateLimitLogEntry } from "../types/index";
import { TimestampMs as TSHelper } from "../types/index";
import { StorageUnavailable } from "../errors/index";
import { computeFullAt } from "../utils/math";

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
        return {
          allowed: true,
          tokensRemaining: result.tokensRemaining,
          tokensConsumed: result.tokensConsumed,
          resetAt: computeFullAt(result.state, now),
          capacity: result.state.capacity,
          latencyMs,
        };
      }
      return { allowed: false, tokensRemaining: result.tokensRemaining, tokensConsumed: 0, retryAfterMs: result.retryAfter, resetAt: result.resetAt, capacity: result.state.capacity, latencyMs };
    } catch (err) {
      const latencyMs = performance.now() - startMs;
      if (err instanceof StorageUnavailable) {
        if (this.strategy === "open") {
          this.onLog?.({
            timestamp: now,
            userId: userId as import("../types/index").UserId,
            endpoint,
            decision: "allowed",
            tokensConsumed: request.tokens,
            tokensRemaining: request.config.capacity,
            bucketCapacity: request.config.capacity,
            latencyMs,
          });
          return { allowed: true, tokensRemaining: request.config.capacity, tokensConsumed: request.tokens, capacity: request.config.capacity, latencyMs, failedOpen: true };
        }
        const retryAfterMs = 5000;
        this.onLog?.({
          timestamp: now,
          userId: userId as import("../types/index").UserId,
          endpoint,
          decision: "rejected",
          tokensConsumed: 0,
          tokensRemaining: 0,
          bucketCapacity: request.config.capacity,
          latencyMs,
          retryAfterMs,
        });
        return { allowed: false, tokensRemaining: 0, tokensConsumed: 0, capacity: request.config.capacity, latencyMs, retryAfterMs, resetAt: TSHelper.from(now + retryAfterMs) };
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
