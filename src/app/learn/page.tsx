import Link from "next/link";
import type { Metadata } from "next";
import { SITE_CONFIG, SITE_URL, serializeJsonLd } from "@/lib/site";

const LEARN_DESCRIPTION =
  "A beginner-friendly, detailed guide to what a rate limiter is, how the Token Bucket lazy-refill algorithm works, real-world use cases, and this project's architecture.";

export const metadata: Metadata = {
  title: "How Token Bucket Works",
  description: LEARN_DESCRIPTION,
  alternates: {
    canonical: "/learn",
  },
  openGraph: {
    type: "article",
    url: `${SITE_URL}/learn`,
    title: "How Token Bucket Works | Rate Limiter Lab",
    description: LEARN_DESCRIPTION,
  },
  twitter: {
    card: "summary_large_image",
    title: "How Token Bucket Works | Rate Limiter Lab",
    description: LEARN_DESCRIPTION,
    creator: SITE_CONFIG.author.twitter,
  },
};

const SECTIONS = [
  { id: "what-is-it", label: "1. What is a Rate Limiter?" },
  { id: "token-bucket", label: "2. How Token Bucket Works" },
  { id: "where-used", label: "3. Real-World Use Cases" },
  { id: "architecture", label: "4. Project Architecture" },
  { id: "modules", label: "5. Codebase Walkthrough" },
  { id: "production", label: "6. Production Design Choices" },
] as const;

const USE_CASES = [
  {
    title: "Login & Auth Protection",
    rule: "5 tokens · +1 every minute",
    strategy: "Fail-Closed",
    tone: "rose" as const,
    description:
      "Stops brute-force password guessing and credential stuffing. A real user who mistypes their password twice gets right in, while an attacker script is locked out after 5 tries.",
  },
  {
    title: "Public REST & GraphQL APIs",
    rule: "10 tokens · +2 every second",
    strategy: "Fail-Open",
    tone: "indigo" as const,
    description:
      "Used by Stripe, GitHub, and AWS API Gateway to ensure one noisy client cannot starve shared servers for everyone else while still allowing short legitimate bursts.",
  },
  {
    title: "Search & Autocomplete",
    rule: "20 tokens · +5 every second",
    strategy: "Fail-Open",
    tone: "emerald" as const,
    description:
      "Users type in quick bursts, firing several queries in a second, then pause to read. Token Bucket handles that burst naturally without punishing normal typing.",
  },
  {
    title: "Expensive Operations",
    rule: "2 tokens · +1 every hour",
    strategy: "Fail-Open",
    tone: "amber" as const,
    description:
      "Protects heavy workloads like file uploads, video transcoding, AI/LLM generations, or email sending where each single request costs real money or CPU.",
  },
];

const MODULES = [
  {
    path: "src/lib/rate-limit/types/index.ts",
    role: "Core Contracts & Branded Types",
    detail:
      "Defines BucketState, BucketConfig, ITokenBucket, IStorage, and branded primitives (BucketKey, TimestampMs, DurationMs) so raw strings or numbers cannot be accidentally swapped. ConsumeResult is a discriminated union—forcing callers to handle both allowed and rejected cases.",
  },
  {
    path: "src/lib/rate-limit/utils/math.ts",
    role: "Pure Lazy-Refill Math",
    detail:
      "Zero side effects and zero I/O. Computes accrued tokens from elapsed time, clamps to [0, capacity], guards against backward NTP clock jumps via Math.max(0, elapsed), validates configs, and rounds Retry-After up with Math.ceil so clients never retry too early.",
  },
  {
    path: "src/lib/rate-limit/algorithms/token-bucket.ts",
    role: "Storage-Agnostic Algorithm",
    detail:
      "Implements consume(), peek(), and reset() against the IStorage interface (Dependency Inversion). Delegates to native atomic storage.consume() when backed by Redis Lua scripts, or synchronous getAndUpdate() when backed by in-memory storage.",
  },
  {
    path: "src/lib/rate-limit/storage/memory-storage.ts",
    role: "In-Memory LRU Storage",
    detail:
      "Single-process backend built on JavaScript Map with true LRU eviction (delete-then-set recency tracking), max bucket cap, and background TTL cleanup with timer.unref() so Node exits cleanly in tests.",
  },
  {
    path: "src/lib/rate-limit/storage/redis-storage.ts",
    role: "Distributed Atomic Redis Backend",
    detail:
      "Executes the entire read → refill → check → deduct → write cycle inside a single Redis Lua script (EVAL). Because Redis executes Lua scripts atomically, concurrent requests across multiple Node.js instances cannot race or bypass limits.",
  },
  {
    path: "src/lib/rate-limit/services/rate-limit-service.ts",
    role: "Resilience & Observability Layer",
    detail:
      "Wraps TokenBucket with fail-open vs. fail-closed handling when StorageUnavailable is thrown, measures per-request latency, computes resetAt, and emits structured RateLimitLogEntry events for logging and live streaming.",
  },
  {
    path: "src/app/api/* & adapters/singleton.ts",
    role: "Next.js App Router & Live SSE",
    detail:
      "Exposes /api/demo, /api/login (fail-closed), /api/search, /api/upload, /api/rate-limit-status, and /api/sse. Returns standard RFC 6585 headers (X-RateLimit-Limit, X-RateLimit-Remaining, X-RateLimit-Reset, Retry-After) and streams live events over Server-Sent Events.",
  },
  {
    path: "tests/unit/math.test.ts & token-bucket.test.ts",
    role: "Deterministic Vitest Suite (49 Tests)",
    detail:
      "Every timestamp is injected via the now parameter—no flaky setTimeout or Date.now() mocking. Covers fractional refills, backward clocks, high-frequency bursts, LRU eviction, invalid input guards, and key collision safety.",
  },
];

export default function LearnPage() {
  const articleJsonLd = {
    "@context": "https://schema.org",
    "@type": "TechArticle",
    headline: "Understanding the Token Bucket Rate Limiter",
    description: LEARN_DESCRIPTION,
    url: `${SITE_URL}/learn`,
    mainEntityOfPage: `${SITE_URL}/learn`,
    author: {
      "@type": "Person",
      name: SITE_CONFIG.author.name,
      url: SITE_CONFIG.author.url,
    },
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#f6f6f3] text-slate-900">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(articleJsonLd) }}
      />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
        {/* ── Left Sticky Table of Contents ─────────────────────────────── */}
        <aside className="hidden lg:block lg:col-span-3">
          <div className="sticky top-6 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
              On This Page
            </p>
            <nav aria-label="Table of contents" className="space-y-1">
              {SECTIONS.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className="block px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-indigo-700 hover:bg-indigo-50/70 transition-colors"
                >
                  {s.label}
                </a>
              ))}
            </nav>

            <div className="mt-4 pt-4 border-t border-slate-100">
              <Link
                href="/"
                className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
              >
                <span>Open Live Simulator</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </aside>

        {/* ── Main Article Content ──────────────────────────────────────── */}
        <article className="lg:col-span-9 space-y-10 pb-12 max-w-[74ch]">
          {/* Hero Header */}
          <header className="rounded-2xl border border-slate-200/90 bg-white p-5 sm:p-7 shadow-2xs">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Understanding the Token Bucket Rate Limiter
            </h1>
            <p className="text-sm sm:text-base text-slate-600 mt-3 leading-relaxed">
              A complete beginner-friendly guide to what rate limiting is, why the{" "}
              <strong className="text-slate-900">Token Bucket</strong> algorithm is the industry
              standard, where it&apos;s used in real systems, and exactly how this project is built
              from math to UI.
            </p>
            <div className="mt-5 flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-medium">
                Next.js App Router
              </span>
              <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-medium">
                TypeScript (Strict)
              </span>
              <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-medium">
                Memory LRU &amp; Redis Lua
              </span>
              <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-medium">
                Server-Sent Events
              </span>
              <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-700 font-medium">
                49 Vitest Unit Tests
              </span>
            </div>
          </header>

          {/* Mobile Quick-Jump Table of Contents */}
          <div className="lg:hidden rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2.5">
              On This Page
            </p>
            <nav aria-label="Mobile table of contents" className="flex flex-wrap gap-1.5">
              {SECTIONS.map((s) => (
                <a
                  key={s.id}
                  href={`#${s.id}`}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs font-medium text-slate-700 hover:text-indigo-700 hover:bg-indigo-50/70 transition-colors"
                >
                  {s.label}
                </a>
              ))}
            </nav>
          </div>

          {/* Section 1: What is a Rate Limiter? */}
          <section id="what-is-it" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              1. What is a Rate Limiter?
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              A <strong>rate limiter</strong> is a gatekeeper that sits in front of your server or
              API and controls how many requests a user (or IP address) is allowed to make within a
              given amount of time.
            </p>
            <p className="text-sm text-slate-700 leading-relaxed">
              Without a rate limiter, a single buggy loop in a mobile app, a web scraper, or a
              malicious attacker can send thousands of requests per second—crashing your database,
              racking up cloud bills, or brute-forcing user passwords. When a user exceeds their
              limit, the rate limiter politely blocks the extra requests with HTTP status{" "}
              <code className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-mono text-xs">
                429 Too Many Requests
              </code>{" "}
              and tells them how long to wait via a{" "}
              <code className="px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-800 font-mono text-xs">
                Retry-After
              </code>{" "}
              header.
            </p>
          </section>

          {/* Section 2: How Token Bucket Works */}
          <section id="token-bucket" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              2. How the Token Bucket Algorithm Works
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              Imagine every user has a physical bucket that holds golden tokens:
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <StepCard
                num="1"
                title="Fixed Capacity"
                body="The bucket can hold at most N tokens (e.g., 10). Extra tokens overflow and are discarded."
              />
              <StepCard
                num="2"
                title="Steady Refill"
                body="New tokens drip in at a constant rate (e.g., 2 per second) whenever the bucket isn't full."
              />
              <StepCard
                num="3"
                title="Spend or Block"
                body="Each request takes 1 token. If the bucket has ≥ 1 token, it's allowed. If empty, it's blocked."
              />
            </div>

            {/* Lazy Refill Explanation */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                The Secret Trick: Lazy Refill (No Background Timers!)
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                A naive implementation might run a <code className="font-mono text-xs">setInterval</code>{" "}
                for every user to add tokens every second. With 1,000,000 users, that would melt
                your CPU. Instead, production rate limiters use <strong>lazy refill</strong>: we
                only calculate newly added tokens <em>at the exact moment a request arrives</em>:
              </p>
              <pre className="rounded-xl bg-slate-900 text-slate-100 p-4 text-xs font-mono overflow-x-auto leading-relaxed">
{`elapsedSeconds = max(0, now - lastRefillAt) / 1000
accruedTokens  = elapsedSeconds * refillRate
currentTokens  = min(capacity, storedTokens + accruedTokens)`}
              </pre>
              <p className="text-xs text-slate-500 leading-relaxed">
                Notice <code className="font-mono text-slate-700">max(0, now - lastRefillAt)</code>:
                if the server clock ever jumps backward (e.g., during an NTP sync), clamping to 0
                prevents subtracting tokens by mistake.
              </p>
            </div>

            {/* Token Bucket vs Fixed Window */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                Why Token Bucket instead of a Simple Fixed Window?
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5">
                  <p className="font-bold text-rose-800 mb-1">Fixed Window Problem</p>
                  <p className="text-rose-950/80 leading-relaxed">
                    With a &ldquo;100 requests per minute&rdquo; window, a user can send 100
                    requests at <strong>00:59</strong> and 100 more at <strong>01:00</strong>—that&apos;s{" "}
                    <strong>200 requests in 2 seconds</strong> right across the boundary.
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5">
                  <p className="font-bold text-emerald-800 mb-1">Token Bucket Advantage</p>
                  <p className="text-emerald-950/80 leading-relaxed">
                    Tokens are consumed and refilled continuously—there is no window boundary to
                    exploit. Users still enjoy natural short bursts up to capacity, followed by a
                    smooth steady rate.
                  </p>
                </div>
              </div>
            </div>
          </section>

          {/* Section 3: Where It's Used */}
          <section id="where-used" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              3. Where Is It Used in the Real World?
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              The four interactive scenarios in the simulator mirror real production endpoints,
              each tuned with a different capacity, refill rate, and failure strategy:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {USE_CASES.map((uc) => (
                <div
                  key={uc.title}
                  className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-2xs flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <h3 className="text-sm font-bold text-slate-900">{uc.title}</h3>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          uc.strategy === "Fail-Closed"
                            ? "bg-rose-50 text-rose-700 border border-rose-200"
                            : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                        }`}
                      >
                        {uc.strategy}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-indigo-600 mb-2">{uc.rule}</p>
                    <p className="text-xs text-slate-600 leading-relaxed">{uc.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Section 4: Architecture */}
          <section id="architecture" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              4. How This Project Is Architected
            </h2>
            <p className="text-sm text-slate-700 leading-relaxed">
              The codebase follows <strong>Clean Architecture</strong> and{" "}
              <strong>Dependency Inversion</strong>: the Token Bucket algorithm never imports Redis,
              Next.js, or HTTP objects. Each layer has one clear responsibility so you can swap
              in-memory storage for Redis without touching a single line of business logic.
            </p>

            {/* Visual Layered Diagram */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-5 space-y-2.5">
              <ArchLayer
                step="Layer 1 · Presentation"
                title="Interactive Lab UI & Server-Sent Events"
                items={["src/app/page.tsx", "src/components/navbar.tsx", "/api/sse"]}
                accent="border-indigo-200 bg-indigo-50/50 text-indigo-900"
              />
              <DownArrow />
              <ArchLayer
                step="Layer 2 · HTTP Boundary"
                title="Next.js App Router API Routes & RFC 6585 Headers"
                items={["/api/demo", "/api/login", "/api/search", "/api/upload", "/api/rate-limit-status"]}
                accent="border-sky-200 bg-sky-50/50 text-sky-900"
              />
              <DownArrow />
              <ArchLayer
                step="Layer 3 · Service & Resilience"
                title="RateLimitService (Fail-Open / Fail-Closed, Latency, Structured Logs)"
                items={["rate-limit-service.ts", "singleton.ts", "config-presets.ts"]}
                accent="border-amber-200 bg-amber-50/50 text-amber-900"
              />
              <DownArrow />
              <ArchLayer
                step="Layer 4 · Pure Domain Core"
                title="TokenBucket Algorithm & Pure Math Utilities"
                items={["token-bucket.ts", "math.ts", "types/index.ts", "errors/index.ts"]}
                accent="border-emerald-200 bg-emerald-50/50 text-emerald-900"
              />
              <DownArrow />
              <ArchLayer
                step="Layer 5 · Pluggable Storage (IStorage)"
                title="MemoryStorage (Single-Node LRU Map)  ⇄  RedisStorage (Distributed Lua Script)"
                items={["memory-storage.ts", "redis-storage.ts"]}
                accent="border-slate-300 bg-slate-100/80 text-slate-900"
              />
            </div>
          </section>

          {/* Section 5: Codebase Walkthrough */}
          <section id="modules" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              5. Detailed Codebase Walkthrough
            </h2>
            <div className="space-y-3">
              {MODULES.map((m) => (
                <div
                  key={m.path}
                  className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                    <h3 className="text-sm font-bold text-slate-900">{m.role}</h3>
                    <code className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-700 break-all sm:break-normal">
                      {m.path}
                    </code>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{m.detail}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Section 6: Production Design Choices */}
          <section id="production" className="scroll-mt-6 space-y-4">
            <h2 className="text-xl font-bold tracking-tight text-slate-900">
              6. Key Production Engineering Details
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Atomic Redis Lua Scripts (No Race Conditions)
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Doing a separate <code className="font-mono">GET</code> and{" "}
                  <code className="font-mono">SET</code> across two servers creates a TOCTOU race
                  condition where both requests read &ldquo;1 token left&rdquo; and both succeed.
                  Running the refill + check + deduct inside a single Redis Lua script guarantees
                  strict atomicity.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Fail-Open vs. Fail-Closed
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  If storage goes down, <code className="font-mono">/api/demo</code> and{" "}
                  <code className="font-mono">/api/search</code> <strong>fail-open</strong>{" "}
                  (prioritizing availability so users aren&apos;t blocked by an outage), while{" "}
                  <code className="font-mono">/api/login</code> <strong>fails-closed</strong>{" "}
                  (prioritizing security against brute-force attacks).
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900">
                  Standard HTTP Rate-Limit Headers
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Every API response includes <code className="font-mono">X-RateLimit-Limit</code>,{" "}
                  <code className="font-mono">X-RateLimit-Remaining</code>,{" "}
                  <code className="font-mono">X-RateLimit-Reset</code>, and on 429 responses,{" "}
                  <code className="font-mono">Retry-After</code> (rounded up in seconds).
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200/90 bg-white p-4 space-y-1.5">
                <h3 className="text-sm font-bold text-slate-900">
                  True LRU &amp; Key Collision Safety
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">
                  <code className="font-mono">MemoryStorage</code> caps total buckets and evicts
                  the least-recently-used key first, while{" "}
                  <code className="font-mono">BucketKey.compose()</code> URI-encodes segments so
                  special characters like <code className="font-mono">:</code> in user IDs can
                  never collide across buckets.
                </p>
              </div>
            </div>

            {/* Bottom CTA */}
            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-2xs">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Ready to see it in action?
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Head back to the interactive lab, send a burst of 20 requests, and watch tokens
                  drain and refill in real time.
                </p>
              </div>
              <Link
                href="/"
                className="shrink-0 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shadow-xs transition-colors"
              >
                Try the Live Lab →
              </Link>
            </div>
          </section>
        </article>
      </div>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StepCard({ num, title, body }: { num: string; title: string; body: string }) {
  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-4 shadow-2xs">
      <span className="w-6 h-6 rounded-full bg-indigo-100 text-indigo-700 text-xs font-bold flex items-center justify-center mb-2">
        {num}
      </span>
      <p className="text-sm font-bold text-slate-900">{title}</p>
      <p className="text-xs text-slate-600 mt-1 leading-relaxed">{body}</p>
    </div>
  );
}

function ArchLayer({
  step,
  title,
  items,
  accent,
}: {
  step: string;
  title: string;
  items: string[];
  accent: string;
}) {
  return (
    <div className={`rounded-xl border px-4 py-3 ${accent}`}>
      <p className="text-[10px] font-bold uppercase tracking-wider opacity-70">{step}</p>
      <p className="text-xs font-bold mt-0.5">{title}</p>
      <div className="flex flex-wrap gap-1.5 mt-2">
        {items.map((item) => (
          <code
            key={item}
            className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/80 border border-black/5 text-slate-700"
          >
            {item}
          </code>
        ))}
      </div>
    </div>
  );
}

function DownArrow() {
  return (
    <div className="flex justify-center text-slate-300" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
        <path
          d="M8 2v11m-3.5-3.5L8 13l3.5-3.5"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}
