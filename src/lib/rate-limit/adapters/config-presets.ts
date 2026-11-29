/**
 * @module adapters/config-presets
 *
 * Pre-defined bucket configurations for each API endpoint.
 * Centralising these prevents magic numbers scattered across route files.
 */

import type { BucketConfig } from "../types/index";
import { validateConfig } from "../utils/math";

export const ENDPOINT_CONFIGS: Record<string, BucketConfig> = {
  demo: { capacity: 10, refillRate: 2 },        // 10 tokens, 2/sec
  login: { capacity: 5, refillRate: 1 / 60 },   // 5 tokens, 1/min
  search: { capacity: 20, refillRate: 5 },         // 20 tokens, 5/sec
  upload: { capacity: 2, refillRate: 1 / 3600 },  // 2 tokens, 1/hr
} as const;

for (const config of Object.values(ENDPOINT_CONFIGS)) {
  validateConfig(config);
}

/**
 * Build standard rate-limit response headers (RFC 6585 compatible).
 *
 * X-RateLimit-Limit     — bucket capacity (max allowed in window)
 * X-RateLimit-Remaining — tokens left after this request
 * X-RateLimit-Reset     — Unix epoch SECONDS when bucket next has 1 token
 * Retry-After           — seconds to wait (only on 429)
 */
export function buildHeaders(params: {
  capacity: number;
  remaining: number;
  resetAt?: number | undefined;   // ms timestamp
  retryAfterMs?: number | undefined;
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
