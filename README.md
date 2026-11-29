# Token Bucket — Interactive Rate Limiter Lab

An interactive, beginner-friendly visual lab and production-grade TypeScript implementation of the **Token Bucket** rate-limiting algorithm, built with **Next.js App Router**, **Tailwind CSS**, **Server-Sent Events (SSE)**, **In-Memory LRU Storage**, and **Atomic Redis Lua Scripts**.

![Next.js](https://img.shields.io/badge/Next.js-16-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6)
![Vitest](https://img.shields.io/badge/Vitest-49%20tests-6E9F18)
![License](https://img.shields.io/badge/License-MIT-green)

---

## Features

- **Interactive Visual Simulator (`/`)**: Single-screen, zero-scroll lab with an animated request pipeline (`Client → Token Bucket → Allowed / Blocked`), 60fps smooth token refill, tactile token coins, per-user isolation (`Alice`, `Bob`, `Charlie`, `Guest`), and guided beginner missions.
- **Built-In Learning Guide (`/learn`)**: Plain-English breakdown of rate limiting, lazy refill math, Token Bucket vs. Fixed Window, real-world use cases, and the project's layered architecture.
- **Clean Architecture & Dependency Inversion**: Pure, storage-agnostic `TokenBucket` algorithm separated from HTTP and storage layers.
- **Pluggable Storage Backends**:
  - `MemoryStorage` — True LRU `Map` with TTL eviction and max-bucket cap for single-node / dev use.
  - `RedisStorage` — Single-round-trip atomic Lua scripts (`EVAL`) to eliminate TOCTOU race conditions across horizontally scaled servers.
- **Fail-Open & Fail-Closed Resilience**: Configurable outage strategy per endpoint (e.g., `/api/demo` fails-open for availability; `/api/login` fails-closed for security).
- **Standard RFC 6585 HTTP Headers**: Returns `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `Retry-After`.
- **Real-Time SSE Feed**: Streams live decisions over `/api/sse` with proper disconnect cleanup.
- **Deterministic Test Suite**: 49 Vitest unit tests with injected timestamps (no flaky timers).

---

## Quick Start

### Prerequisites

- **Node.js** 20+
- **pnpm** (recommended) or npm

### Install & Run

```bash
# 1. Install dependencies
pnpm install

# 2. Start the development server
pnpm run dev
```

Open [http://localhost:3000](http://localhost:3000) to launch the interactive lab, or visit [http://localhost:3000/learn](http://localhost:3000/learn) for the visual guide.

### Scripts

| Command | Description |
| --- | --- |
| `pnpm run dev` | Start Next.js development server |
| `pnpm run build` | Create production build |
| `pnpm run start` | Run production server |
| `pnpm test` | Run all Vitest unit tests once |
| `pnpm run test:watch` | Run Vitest in watch mode |
| `pnpm run test:coverage` | Generate test coverage report |
| `pnpm run lint` | Run ESLint |

---

## How Token Bucket Works

Instead of running background timers for every user, this implementation uses **lazy refill**—calculating accrued tokens on demand when a request arrives:

```ts
elapsedSeconds = Math.max(0, now - lastRefillAt) / 1000;
accruedTokens  = elapsedSeconds * refillRate;
currentTokens  = Math.min(capacity, storedTokens + accruedTokens);
```

- If `currentTokens >= tokensRequested`: the request is **allowed** (`200 OK`) and `tokensRequested` is deducted.
- Otherwise: the request is **rejected** (`429 Too Many Requests`) with `Retry-After` rounded up via `Math.ceil` so clients never retry too early.

---

## Architecture

```text
src/
├── app/
│   ├── page.tsx                  # Single-viewport interactive visual lab
│   ├── learn/page.tsx            # Detailed beginner & architecture guide
│   └── api/
│       ├── demo/route.ts         # GET  (10 tokens, +2/sec, fail-open)
│       ├── login/route.ts        # POST (5 tokens, +1/min, fail-closed)
│       ├── search/route.ts       # GET  (20 tokens, +5/sec, fail-open)
│       ├── upload/route.ts       # POST (2 tokens, +1/hr, fail-open)
│       ├── rate-limit-status/    # GET peek / DELETE reset bucket
│       └── sse/route.ts          # Real-time Server-Sent Events stream
├── components/
│   └── navbar.tsx                # Extensible top navigation bar
└── lib/rate-limit/
    ├── types/index.ts            # Branded types & discriminated unions
    ├── errors/index.ts           # Typed RateLimitError hierarchy
    ├── utils/math.ts             # Pure lazy-refill & timing math
    ├── algorithms/token-bucket.ts# Storage-agnostic core algorithm
    ├── storage/
    │   ├── memory-storage.ts     # In-memory LRU + TTL storage
    │   └── redis-storage.ts      # Atomic Redis Lua script storage
    ├── services/
    │   └── rate-limit-service.ts # Fail-open/closed + latency + logging
    └── adapters/
        ├── config-presets.ts     # Validated presets & RFC 6585 headers
        └── singleton.ts          # HMR-safe storage & SSE event bus
tests/
└── unit/
    ├── math.test.ts              # Pure math & validation tests
    └── token-bucket.test.ts      # Algorithm, refill & LRU tests
```

---

## Using the Rate Limiter Library Directly

### With In-Memory Storage

```ts
import { TokenBucket } from "@/lib/rate-limit/algorithms/token-bucket";
import { MemoryStorage } from "@/lib/rate-limit/storage/memory-storage";
import { BucketKey, TimestampMs } from "@/lib/rate-limit/types";

const storage = new MemoryStorage({ ttlMs: 5 * 60 * 1000, maxBuckets: 10_000 });
const bucket = new TokenBucket(storage);

const result = await bucket.consume({
  key: BucketKey.compose("alice", "api"),
  tokens: 1,
  config: { capacity: 10, refillRate: 2 },
  now: TimestampMs.now(),
});

if (result.allowed) {
  console.log("Allowed! Remaining:", result.tokensRemaining);
} else {
  console.log("Rate limited! Retry after (ms):", result.retryAfter);
}
```

### With Redis (Distributed / Multi-Instance)

```ts
import Redis from "ioredis";
import { TokenBucket } from "@/lib/rate-limit/algorithms/token-bucket";
import { RedisStorage } from "@/lib/rate-limit/storage/redis-storage";

const redis = new Redis(process.env.REDIS_URL);
const bucket = new TokenBucket(new RedisStorage(redis, { ttlMs: 3_600_000 }));
```

---

## API Endpoints

| Endpoint | Method | Preset | Failure Strategy |
| --- | --- | --- | --- |
| `/api/demo?user=alice` | `GET` | 10 max · +2/sec | Fail-Open |
| `/api/login?user=alice` | `POST` | 5 max · +1/min | Fail-Closed |
| `/api/search?user=alice` | `GET` | 20 max · +5/sec | Fail-Open |
| `/api/upload?user=alice` | `POST` | 2 max · +1/hr | Fail-Open |
| `/api/rate-limit-status?user=alice&endpoint=demo` | `GET` | Peek bucket state | — |
| `/api/rate-limit-status?user=alice&endpoint=demo` | `DELETE` | Reset single bucket | — |
| `/api/sse` | `GET` | Live SSE event stream | — |

### Environment Variables (Optional)

| Variable | Description |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL` | Canonical production URL (e.g. `https://rate-limiter.abhxy.com`) used for `sitemap.xml`, `robots.txt`, canonical links, and Open Graph metadata. |
| `ADMIN_RESET_TOKEN` | Required in `x-admin-token` header to authorize `DELETE /api/rate-limit-status?user=__all__` (global clear is disabled in production when unset). |

---

## Contributing

Contributions are welcome! Whether you want to add another rate-limiting algorithm (Sliding Window, Leaky Bucket, Fixed Window) to the navbar, expand the test suite, or improve the visualizers:

1. Fork the repository and create a feature branch (`git checkout -b feat/sliding-window`).
2. Add your route under `src/app/<algorithm>/page.tsx` and register it in `NAV_LINKS` inside `src/components/navbar.tsx`.
3. Run checks before opening a PR:
   ```bash
   npx tsc --noEmit
   pnpm run lint
   pnpm test
   ```

## License

MIT
