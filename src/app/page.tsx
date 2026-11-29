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

const USER_COLORS: Record<User, string> = {
  alice: "#a78bfa",
  bob: "#34d399",
  charlie: "#f97316",
  anonymous: "#94a3b8",
};

const ENDPOINT_COLORS: Record<Endpoint, string> = {
  demo: "#60a5fa",
  login: "#f43f5e",
  search: "#34d399",
  upload: "#f97316",
};

export default function Dashboard() {
  const [user, setUser] = useState<User>("alice");
  const [endpoint, setEndpoint] = useState<Endpoint>("demo");
  const [status, setStatus] = useState<BucketStatus | null>(null);
  const [log, setLog] = useState<RequestRecord[]>([]);
  const [connected, setConnected] = useState(false);
  const [isSpamming, setIsSpamming] = useState(false);
  const [stats, setStats] = useState({ allowed: 0, rejected: 0, totalLatency: 0, count: 0 });
  const [animatingTokens, setAnimatingTokens] = useState(false);
  const [lastDecision, setLastDecision] = useState<"allowed" | "rejected" | null>(null);

  const animTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── SSE Connection ─────────────────────────────────────────────────────────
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
          ...(entry.retryAfterMs !== undefined ? { retryAfterMs: entry.retryAfterMs } : {}),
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
        if (animTimeoutRef.current) clearTimeout(animTimeoutRef.current);
        animTimeoutRef.current = setTimeout(() => setAnimatingTokens(false), 600);
      }
    };
    return () => {
      es.close();
      if (animTimeoutRef.current) clearTimeout(animTimeoutRef.current);
    };
  }, [user, endpoint]);

  // ── Bucket polling (every 500ms) ──────────────────────────────────────────
  const pollStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/rate-limit-status?user=${user}&endpoint=${endpoint}`);
      if (res.ok) setStatus(await res.json() as BucketStatus);
    } catch { /* ignore */ }
  }, [user, endpoint]);

  useEffect(() => {
    let active = true;
    const fetchStatus = async () => {
      try {
        const res = await fetch(`/api/rate-limit-status?user=${user}&endpoint=${endpoint}`);
        if (active && res.ok) setStatus(await res.json() as BucketStatus);
      } catch { /* ignore */ }
    };
    void fetchStatus();
    const id = setInterval(() => { void fetchStatus(); }, 500);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [user, endpoint]);

  // ── Request sender ─────────────────────────────────────────────────────────
  const sendRequests = useCallback(async (count: number) => {
    const method = ENDPOINT_CONFIG[endpoint]?.method ?? "GET";
    const url = `/api/${endpoint}?user=${user}`;
    const reqs = Array.from({ length: count }, () =>
      fetch(url, { method }).catch(() => null)
    );
    await Promise.all(reqs);
    await pollStatus();
  }, [user, endpoint, pollStatus]);

  useEffect(() => {
    if (!isSpamming) return;
    let active = true;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      if (!active) return;
      void sendRequests(1);
      timerId = setTimeout(fire, 200);
    };
    fire();
    return () => {
      active = false;
      if (timerId) clearTimeout(timerId);
    };
  }, [isSpamming, sendRequests]);

  const startSpam = useCallback(() => setIsSpamming(true), []);
  const stopSpam = useCallback(() => setIsSpamming(false), []);

  const resetContextState = useCallback(() => {
    setStatus(null);
    setLog([]);
    setStats({ allowed: 0, rejected: 0, totalLatency: 0, count: 0 });
    setLastDecision(null);
  }, []);

  const resetBucket = useCallback(async () => {
    await fetch(`/api/rate-limit-status?user=${user}&endpoint=${endpoint}`, { method: "DELETE" });
    setLog([]);
    setStats({ allowed: 0, rejected: 0, totalLatency: 0, count: 0 });
    setLastDecision(null);
    await pollStatus();
  }, [user, endpoint, pollStatus]);

  const sendRandom = useCallback(async () => {
    const burst = Math.floor(Math.random() * 8) + 3;
    await sendRequests(burst);
  }, [sendRequests]);

  const defaultConfig = ENDPOINT_CONFIG[endpoint];
  const tokens = status?.tokens ?? defaultConfig.capacity;
  const cap = status?.capacity ?? defaultConfig.capacity;
  const currentRefillRate = status?.refillRate ?? defaultConfig.refillRate;
  const fillPct = Math.max(0, Math.min(100, (tokens / cap) * 100));
  const avgLatency = stats.count > 0 ? (stats.totalLatency / stats.count).toFixed(1) : "—";

  const retryAfterSec =
    status && tokens < 1
      ? status.refillRate > 0
        ? (1 - tokens) / status.refillRate
        : Infinity
      : 0;

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100 font-sans">
      {/* Header */}
      <header className="border-b border-gray-800 bg-gray-900/80 backdrop-blur-sm sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-lg bg-violet-600 flex items-center justify-center text-sm font-bold">TB</div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Token Bucket</h1>
              <p className="text-xs text-gray-500">Rate Limiter Visualizer</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${connected ? "bg-emerald-400" : "bg-red-400"}`} />
            <span className="text-xs text-gray-400">{connected ? "SSE Connected" : "Disconnected"}</span>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-6 py-8 grid grid-cols-1 lg:grid-cols-3 gap-6">

        {/* ── Left Column ───────────────────────────────────────── */}
        <div className="lg:col-span-1 flex flex-col gap-6">

          {/* Bucket Visualizer */}
          <div className="bg-gray-900 rounded-2xl border border-gray-800 p-6">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-4">Bucket State</h2>
            <BucketSVG fillPct={fillPct} tokens={tokens} capacity={cap} animating={animatingTokens} decision={lastDecision} />
            <div className="grid grid-cols-2 gap-3 mt-5">
              <Stat label="Tokens" value={tokens.toFixed(2)} color="text-violet-300" />
              <Stat label="Capacity" value={String(cap)} color="text-blue-300" />
              <Stat label="Refill/sec" value={currentRefillRate.toFixed(4)} color="text-emerald-300" />
              <Stat label="Fill %" value={`${fillPct.toFixed(1)}%`} color="text-amber-300" />
            </div>
          </div>

          {/* Timing */}
          <div className="bg-gray-900 rounded-2xl border border-gray-800 p-6">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-4">Timing</h2>
            <div className="space-y-3">
              <TimingRow label="Retry After" value={status ? (Number.isFinite(retryAfterSec) ? `${retryAfterSec.toFixed(1)}s` : "∞") : "—"} />
              <TimingRow label="Time to Full" value={status ? `${(status.timeToFullMs / 1000).toFixed(1)}s` : "—"} />
              <TimingRow label="Last Refill" value={status ? new Date(status.lastRefillAt).toLocaleTimeString() : "—"} />
              <TimingRow label="Full At" value={status ? new Date(status.fullAt).toLocaleTimeString() : "—"} />
            </div>
          </div>
        </div>

        {/* ── Middle Column ─────────────────────────────────────── */}
        <div className="lg:col-span-1 flex flex-col gap-6">

          {/* User & Endpoint */}
          <div className="bg-gray-900 rounded-2xl border border-gray-800 p-6">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-4">Context</h2>
            <div className="mb-4">
              <p className="text-xs text-gray-500 mb-2">User</p>
              <div className="flex gap-2 flex-wrap">
                {USERS.map(u => (
                  <button key={u} onClick={() => { setUser(u); resetContextState(); }}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${user === u
                        ? "border-transparent text-gray-950"
                        : "border-gray-700 text-gray-400 hover:border-gray-500"
                      }`}
                    style={user === u ? { backgroundColor: USER_COLORS[u] } : {}}>
                    {u}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <p className="text-xs text-gray-500 mb-2">Endpoint</p>
              <div className="flex gap-2 flex-wrap">
                {ENDPOINTS.map(ep => (
                  <button key={ep} onClick={() => { setEndpoint(ep); resetContextState(); }}
                    className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-all ${endpoint === ep
                        ? "border-transparent text-gray-950"
                        : "border-gray-700 text-gray-400 hover:border-gray-500"
                      }`}
                    style={endpoint === ep ? { backgroundColor: ENDPOINT_COLORS[ep] } : {}}>
                    {ep}
                  </button>
                ))}
              </div>
              {endpoint && (
                <p className="text-xs text-gray-600 mt-2">
                  Capacity: {ENDPOINT_CONFIG[endpoint]?.capacity} · Refill: {
                    endpoint === "login" ? "1/min" :
                      endpoint === "upload" ? "1/hr" :
                        `${ENDPOINT_CONFIG[endpoint]?.refillRate}/sec`
                  }
                </p>
              )}
            </div>
          </div>

          {/* Controls */}
          <div className="bg-gray-900 rounded-2xl border border-gray-800 p-6">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-4">Controls</h2>
            <div className="grid grid-cols-2 gap-2 mb-4">
              <ActionBtn label="Send 1" onClick={() => sendRequests(1)} color="violet" />
              <ActionBtn label="Send 5" onClick={() => sendRequests(5)} color="blue" />
              <ActionBtn label="Send 20" onClick={() => sendRequests(20)} color="blue" />
              <ActionBtn label="Random Burst" onClick={sendRandom} color="amber" />
              {!isSpamming
                ? <ActionBtn label="Auto Spam" onClick={startSpam} color="orange" />
                : <ActionBtn label="Stop Spam" onClick={stopSpam} color="red" />
              }
              <ActionBtn label="Reset Bucket" onClick={resetBucket} color="gray" />
            </div>
          </div>

          {/* Stats */}
          <div className="bg-gray-900 rounded-2xl border border-gray-800 p-6">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-4">Session Stats</h2>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Allowed" value={String(stats.allowed)} color="text-emerald-400" />
              <Stat label="Rejected" value={String(stats.rejected)} color="text-red-400" />
              <Stat label="Avg Latency" value={`${avgLatency}ms`} color="text-blue-300" />
              <Stat label="Total" value={String(stats.count)} color="text-gray-300" />
            </div>
            {stats.count > 0 && (
              <div className="mt-4">
                <div className="flex justify-between text-xs text-gray-500 mb-1">
                  <span>Accept rate</span>
                  <span>{((stats.allowed / stats.count) * 100).toFixed(0)}%</span>
                </div>
                <div className="h-2 bg-gray-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                    style={{ width: `${(stats.allowed / stats.count) * 100}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* ── Right Column ──────────────────────────────────────── */}
        <div className="lg:col-span-1 flex flex-col gap-6">

          {/* Mini graph */}
          <div className="bg-gray-900 rounded-2xl border border-gray-800 p-6">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-4">Request Graph</h2>
            <RequestGraph log={log} capacity={cap} />
          </div>

          {/* Timeline */}
          <div className="bg-gray-900 rounded-2xl border border-gray-800 p-6 flex-1">
            <h2 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-4">Live Request Log</h2>
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1" style={{ scrollbarWidth: "thin" }}>
              {log.length === 0 && (
                <p className="text-sm text-gray-600 text-center py-8">No requests yet. Hit a button above.</p>
              )}
              {log.map(rec => (
                <LogEntry key={rec.id} record={rec} />
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Explanation footer */}
      <footer className="border-t border-gray-800 mt-8">
        <div className="max-w-7xl mx-auto px-6 py-6">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wider mb-3">How Token Bucket Works</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm text-gray-500">
            <div>
              <p className="text-gray-300 font-medium mb-1">Burst Tolerance</p>
              <p>The bucket can accumulate up to <code className="text-violet-400">capacity</code> tokens. A full bucket allows a burst of that many requests instantly.</p>
            </div>
            <div>
              <p className="text-gray-300 font-medium mb-1">Lazy Refill</p>
              <p>Tokens are not added by a background timer. They are calculated on-demand when a request arrives, based on elapsed time × refill rate.</p>
            </div>
            <div>
              <p className="text-gray-300 font-medium mb-1">vs Fixed Window</p>
              <p>Fixed Window allows 200 requests in 2 seconds at window boundaries. Token Bucket prevents this by consuming tokens continuously.</p>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Stat({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="bg-gray-800/60 rounded-xl p-3">
      <p className="text-xs text-gray-500 mb-1">{label}</p>
      <p className={`text-lg font-bold font-mono ${color}`}>{value}</p>
    </div>
  );
}

function TimingRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between items-center py-2 border-b border-gray-800 last:border-0">
      <span className="text-sm text-gray-500">{label}</span>
      <span className="text-sm font-mono text-gray-200">{value}</span>
    </div>
  );
}

const COLOR_MAP: Record<string, string> = {
  violet: "bg-violet-600 hover:bg-violet-500 text-white",
  blue: "bg-blue-700 hover:bg-blue-600 text-white",
  amber: "bg-amber-600 hover:bg-amber-500 text-white",
  orange: "bg-orange-600 hover:bg-orange-500 text-white",
  red: "bg-red-700 hover:bg-red-600 text-white",
  gray: "bg-gray-700 hover:bg-gray-600 text-gray-200",
};

function ActionBtn({ label, onClick, color }: { label: string; onClick: () => void; color: string }) {
  return (
    <button
      onClick={onClick}
      className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-all active:scale-95 ${COLOR_MAP[color] ?? COLOR_MAP["gray"]}`}>
      {label}
    </button>
  );
}

function LogEntry({ record }: { record: RequestRecord }) {
  return (
    <div className={`flex items-start gap-3 p-2.5 rounded-lg text-xs transition-all ${record.allowed ? "bg-emerald-900/20 border border-emerald-800/30" : "bg-red-900/20 border border-red-800/30"}`}>
      <div className={`mt-0.5 w-2 h-2 rounded-full flex-shrink-0 ${record.allowed ? "bg-emerald-400" : "bg-red-400"}`} />
      <div className="flex-1 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <span className={`font-semibold ${record.allowed ? "text-emerald-400" : "text-red-400"}`}>
            {record.allowed ? "ALLOWED" : "REJECTED"}
          </span>
          <span className="text-gray-600">{record.latencyMs.toFixed(1)}ms</span>
        </div>
        <div className="text-gray-500 mt-0.5 font-mono">
          {record.tokensRemaining.toFixed(2)} tokens left
          {record.retryAfterMs ? ` · retry in ${(record.retryAfterMs / 1000).toFixed(1)}s` : ""}
        </div>
      </div>
    </div>
  );
}

function BucketSVG({
  fillPct, tokens, capacity, animating, decision
}: {
  fillPct: number;
  tokens: number;
  capacity: number;
  animating: boolean;
  decision: "allowed" | "rejected" | null;
}) {
  const W = 200, H = 220;
  const bx = 30, by = 20, bw = 140, bh = 160;
  const waterH = (fillPct / 100) * bh;
  const waterY = by + bh - waterH;

  const fillColor = fillPct > 60 ? "#4ade80" : fillPct > 25 ? "#facc15" : "#f87171";
  const glowColor = decision === "allowed" ? "#4ade80" : decision === "rejected" ? "#f87171" : "transparent";

  return (
    <div className="flex justify-center">
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        <defs>
          <clipPath id="bucketClip">
            <rect x={bx} y={by} width={bw} height={bh} rx={8} />
          </clipPath>
          <linearGradient id="waterGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fillColor} stopOpacity={0.9} />
            <stop offset="100%" stopColor={fillColor} stopOpacity={0.6} />
          </linearGradient>
          <filter id="glow">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>

        {/* Bucket outline */}
        <rect x={bx} y={by} width={bw} height={bh} rx={8}
          fill="none" stroke="#374151" strokeWidth={2} />

        {/* Glow effect on decision */}
        {animating && (
          <rect x={bx - 2} y={by - 2} width={bw + 4} height={bh + 4} rx={10}
            fill="none" stroke={glowColor} strokeWidth={3} opacity={0.7} filter="url(#glow)"
            style={{ animation: "pulse 0.6s ease-out" }} />
        )}

        {/* Water fill */}
        <rect
          x={bx} y={waterY} width={bw} height={waterH}
          fill="url(#waterGrad)"
          clipPath="url(#bucketClip)"
          rx={waterH >= bh ? 8 : 0}
          style={{ transition: "y 0.4s ease-out, height 0.4s ease-out" }}
        />

        {/* Wave on top of water */}
        {waterH > 4 && (
          <path
            d={`M${bx},${waterY} Q${bx + bw * 0.25},${waterY - 4} ${bx + bw * 0.5},${waterY} Q${bx + bw * 0.75},${waterY + 4} ${bx + bw},${waterY} L${bx + bw},${waterY + 10} L${bx},${waterY + 10} Z`}
            fill={fillColor} opacity={0.4} clipPath="url(#bucketClip)"
          />
        )}

        {/* Center text */}
        <text x={bx + bw / 2} y={by + bh / 2 - 8} textAnchor="middle" fill="white" fontSize={26} fontWeight="bold" fontFamily="monospace">
          {tokens.toFixed(1)}
        </text>
        <text x={bx + bw / 2} y={by + bh / 2 + 14} textAnchor="middle" fill="#9ca3af" fontSize={11} fontFamily="sans-serif">
          of {capacity} tokens
        </text>

        {/* Refill drop indicator */}
        <g transform={`translate(${bx + bw + 12}, ${by + 10})`}>
          <line x1={0} y1={0} x2={0} y2={bh} stroke="#374151" strokeWidth={1} strokeDasharray="4 3" />
          <rect x={-28} y={bh * (1 - fillPct / 100) - 6} width={24} height={12} rx={3}
            fill="#1f2937" stroke="#4b5563" strokeWidth={1} />
          <text x={-16} y={bh * (1 - fillPct / 100) + 4} textAnchor="middle"
            fill={fillColor} fontSize={8} fontFamily="monospace">
            {fillPct.toFixed(0)}%
          </text>
        </g>

        {/* Bucket label */}
        <text x={bx + bw / 2} y={by + bh + 20} textAnchor="middle" fill="#6b7280" fontSize={10}>
          Token Bucket
        </text>
      </svg>
    </div>
  );
}

function RequestGraph({ log, capacity }: { log: RequestRecord[]; capacity: number }) {
  const W = 280, H = 80;
  const recent = log.slice(0, 30).reverse();

  if (recent.length === 0) {
    return (
      <svg width={W} height={H} className="w-full">
        <text x={W / 2} y={H / 2} textAnchor="middle" fill="#4b5563" fontSize={12}>
          No data yet
        </text>
      </svg>
    );
  }

  const barW = Math.max(4, (W - 20) / recent.length - 2);

  return (
    <svg width="100%" height={H} viewBox={`0 0 ${W} ${H}`}>
      {recent.map((rec, i) => {
        const pct = Math.min(1, rec.tokensRemaining / capacity);
        const barH = Math.max(2, pct * (H - 20));
        const x = 10 + i * ((W - 20) / recent.length);
        const y = H - 10 - barH;
        return (
          <g key={rec.id}>
            <rect x={x} y={y} width={barW} height={barH} rx={2}
              fill={rec.allowed ? "#4ade80" : "#f87171"} opacity={0.8} />
          </g>
        );
      })}
      <text x={10} y={H - 2} fill="#4b5563" fontSize={9}>older</text>
      <text x={W - 10} y={H - 2} textAnchor="end" fill="#4b5563" fontSize={9}>newer</text>
    </svg>
  );
}
