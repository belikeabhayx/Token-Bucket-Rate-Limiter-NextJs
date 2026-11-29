"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import type { SSEEvent, RateLimitLogEntry } from "@/lib/rate-limit/types";

const USERS = [
  { id: "alice", label: "Alice", color: "#4f46e5", bg: "#eef2ff" },
  { id: "bob", label: "Bob", color: "#059669", bg: "#ecfdf5" },
  { id: "charlie", label: "Charlie", color: "#ea580c", bg: "#fff7ed" },
  { id: "anonymous", label: "Guest", color: "#475569", bg: "#f1f5f9" },
] as const;
type UserId = (typeof USERS)[number]["id"];

const SCENARIOS = [
  {
    id: "demo",
    label: "Demo API",
    method: "GET" as const,
    capacity: 10,
    refillRate: 2,
    ruleText: "10 max · +2/sec",
    refillPlain: "2 tokens / sec",
  },
  {
    id: "login",
    label: "Login Page",
    method: "POST" as const,
    capacity: 5,
    refillRate: 1 / 60,
    ruleText: "5 max · +1/min",
    refillPlain: "1 token / min",
  },
  {
    id: "search",
    label: "Search Bar",
    method: "GET" as const,
    capacity: 20,
    refillRate: 5,
    ruleText: "20 max · +5/sec",
    refillPlain: "5 tokens / sec",
  },
  {
    id: "upload",
    label: "File Upload",
    method: "POST" as const,
    capacity: 2,
    refillRate: 1 / 3600,
    ruleText: "2 max · +1/hr",
    refillPlain: "1 token / hr",
  },
] as const;
type EndpointId = (typeof SCENARIOS)[number]["id"];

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

interface FlyingPacket {
  id: string;
  allowed: boolean;
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const mins = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (mins < 60) return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export default function Dashboard() {
  const [user, setUser] = useState<UserId>("alice");
  const [endpoint, setEndpoint] = useState<EndpointId>("demo");
  const [status, setStatus] = useState<BucketStatus | null>(null);
  const [syncedAt, setSyncedAt] = useState<number>(() => Date.now());
  const [displayTokens, setDisplayTokens] = useState<number>(10);
  const [log, setLog] = useState<RequestRecord[]>([]);
  const [packets, setPackets] = useState<FlyingPacket[]>([]);
  const [connected, setConnected] = useState(false);
  const [isSpamming, setIsSpamming] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [stats, setStats] = useState({ allowed: 0, rejected: 0, count: 0 });
  const [lastRecord, setLastRecord] = useState<RequestRecord | null>(null);
  const [gateFlash, setGateFlash] = useState<"allowed" | "rejected" | null>(null);

  // Interactive beginner discovery checklist
  const [missions, setMissions] = useState({
    sentFirst: false,
    hitLimit: false,
    switchedUser: false,
  });

  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipSseRef = useRef<number>(0);
  const skipResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scenario = SCENARIOS.find((s) => s.id === endpoint) ?? SCENARIOS[0];
  const currentUser = USERS.find((u) => u.id === user) ?? USERS[0];

  const capacity = status?.capacity ?? scenario.capacity;
  const refillRate = status?.refillRate ?? scenario.refillRate;

  // ── 60fps smooth token interpolation between server polls ──────────────────
  useEffect(() => {
    let rafId = 0;
    const baseTokens = status?.tokens ?? scenario.capacity;

    const tick = () => {
      const elapsedSec = Math.max(0, (Date.now() - syncedAt) / 1000);
      const interpolated = Math.min(capacity, baseTokens + elapsedSec * refillRate);
      setDisplayTokens(interpolated);
      if (interpolated < capacity && refillRate > 0) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [status, syncedAt, capacity, refillRate, scenario.capacity]);

  // ── Spawn a flying packet animation along the SVG pipeline ─────────────────
  const spawnPacket = useCallback((allowed: boolean) => {
    const id = `${Date.now()}-${Math.random()}`;
    setPackets((prev) => [...prev.slice(-14), { id, allowed }]);
    setTimeout(() => {
      setPackets((prev) => prev.filter((p) => p.id !== id));
    }, 760);
  }, []);

  const recordOutcome = useCallback(
    (rec: RequestRecord) => {
      setLog((prev) => [rec, ...prev].slice(0, 60));
      setLastRecord(rec);
      setStats((prev) => ({
        allowed: prev.allowed + (rec.allowed ? 1 : 0),
        rejected: prev.rejected + (rec.allowed ? 0 : 1),
        count: prev.count + 1,
      }));
      setMissions((prev) => ({
        ...prev,
        sentFirst: true,
        hitLimit: prev.hitLimit || !rec.allowed,
      }));
      spawnPacket(rec.allowed);
      setGateFlash(rec.allowed ? "allowed" : "rejected");
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      flashTimerRef.current = setTimeout(() => setGateFlash(null), 420);
    },
    [spawnPacket],
  );

  // ── SSE Connection (for external/other-tab traffic) ───────────────────────
  useEffect(() => {
    const es = new EventSource("/api/sse");
    es.onopen = () => setConnected(true);
    es.onerror = () => setConnected(false);
    es.onmessage = (e: MessageEvent<string>) => {
      const event = JSON.parse(e.data) as SSEEvent;
      if (event.type === "request-log") {
        const entry = event.payload as RateLimitLogEntry;
        if (entry.endpoint !== endpoint || String(entry.userId) !== user) return;
        // Skip SSE echoes for requests already recorded directly from fetch()
        if (skipSseRef.current > 0) {
          skipSseRef.current -= 1;
          return;
        }
        const allowed = entry.decision === "allowed";
        const rec: RequestRecord = {
          id: `${entry.timestamp}-${Math.random()}`,
          timestamp: entry.timestamp,
          userId: String(entry.userId),
          endpoint: entry.endpoint,
          allowed,
          tokensRemaining: entry.tokensRemaining,
          latencyMs: entry.latencyMs,
          ...(entry.retryAfterMs !== undefined ? { retryAfterMs: entry.retryAfterMs } : {}),
        };
        recordOutcome(rec);
      }
    };
    return () => {
      es.close();
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
      if (skipResetTimerRef.current) clearTimeout(skipResetTimerRef.current);
    };
  }, [user, endpoint, recordOutcome]);

  // ── Bucket polling (server truth sync every 500ms) ─────────────────────────
  const pollStatus = useCallback(async () => {
    try {
      const res = await fetch(`/api/rate-limit-status?user=${user}&endpoint=${endpoint}`);
      if (res.ok) {
        const data = (await res.json()) as BucketStatus;
        setStatus(data);
        setSyncedAt(Date.now());
      }
    } catch {
      /* ignore */
    }
  }, [user, endpoint]);

  useEffect(() => {
    let active = true;
    const fetchStatus = async () => {
      try {
        const res = await fetch(`/api/rate-limit-status?user=${user}&endpoint=${endpoint}`);
        if (active && res.ok) {
          const data = (await res.json()) as BucketStatus;
          setStatus(data);
          setSyncedAt(Date.now());
        }
      } catch {
        /* ignore */
      }
    };
    void fetchStatus();
    const id = setInterval(() => {
      void fetchStatus();
    }, 500);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [user, endpoint]);

  // ── Request sender (records directly from HTTP responses for instant UI) ───
  const sendRequests = useCallback(
    async (count: number, actionId?: string) => {
      if (actionId) setBusyAction(actionId);
      skipSseRef.current += count;
      if (skipResetTimerRef.current) clearTimeout(skipResetTimerRef.current);
      skipResetTimerRef.current = setTimeout(() => {
        skipSseRef.current = 0;
      }, 2500);

      try {
        const url = `/api/${endpoint}?user=${user}`;
        const reqs = Array.from({ length: count }, async () => {
          const started = performance.now();
          try {
            const res = await fetch(url, { method: scenario.method });
            const latencyMs = performance.now() - started;
            const body = (await res.json().catch(() => ({}))) as {
              tokensRemaining?: number;
              retryAfterMs?: number;
            };
            const headerRemaining = Number(res.headers.get("X-RateLimit-Remaining"));
            const tokensRemaining =
              typeof body.tokensRemaining === "number"
                ? body.tokensRemaining
                : Number.isFinite(headerRemaining)
                  ? headerRemaining
                  : 0;
            const retryAfterMs =
              typeof body.retryAfterMs === "number"
                ? body.retryAfterMs
                : res.headers.get("Retry-After")
                  ? Number(res.headers.get("Retry-After")) * 1000
                  : undefined;

            recordOutcome({
              id: `${Date.now()}-${Math.random()}`,
              timestamp: Date.now(),
              userId: user,
              endpoint,
              allowed: res.ok,
              tokensRemaining,
              latencyMs,
              ...(retryAfterMs !== undefined ? { retryAfterMs } : {}),
            });
          } catch {
            /* ignore network errors */
          }
        });
        await Promise.all(reqs);
        await pollStatus();
      } finally {
        if (actionId) setBusyAction(null);
      }
    },
    [user, endpoint, scenario.method, pollStatus, recordOutcome],
  );

  useEffect(() => {
    if (!isSpamming) return;
    let active = true;
    let timerId: ReturnType<typeof setTimeout> | null = null;
    const fire = () => {
      if (!active) return;
      void sendRequests(1);
      timerId = setTimeout(fire, 220);
    };
    fire();
    return () => {
      active = false;
      if (timerId) clearTimeout(timerId);
    };
  }, [isSpamming, sendRequests]);

  const resetContextState = useCallback(() => {
    setStatus(null);
    setSyncedAt(Date.now());
    setLog([]);
    setPackets([]);
    setStats({ allowed: 0, rejected: 0, count: 0 });
    setLastRecord(null);
  }, []);

  const clearHistory = useCallback(() => {
    setLog([]);
    setStats({ allowed: 0, rejected: 0, count: 0 });
    setLastRecord(null);
  }, []);

  const resetBucket = useCallback(async () => {
    setBusyAction("reset");
    try {
      await fetch(`/api/rate-limit-status?user=${user}&endpoint=${endpoint}`, {
        method: "DELETE",
      });
      setLog([]);
      setStats({ allowed: 0, rejected: 0, count: 0 });
      setLastRecord(null);
      await pollStatus();
    } finally {
      setBusyAction(null);
    }
  }, [user, endpoint, pollStatus]);

  const wholeTokens = Math.floor(displayTokens);
  const partialFraction = Math.max(0, Math.min(1, displayTokens - wholeTokens));
  const isFull = displayTokens >= capacity - 0.01;
  const isEmpty = displayTokens < 1;

  const secondsUntilNextToken =
    !isFull && refillRate > 0 ? (1 - partialFraction) / refillRate : 0;
  const secondsUntilFull =
    !isFull && refillRate > 0 ? (capacity - displayTokens) / refillRate : 0;
  const acceptPct = stats.count > 0 ? (stats.allowed / stats.count) * 100 : 0;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:overflow-hidden bg-[#f6f6f3] text-slate-900">
      {/* ── Scenario & User Bar ─────────────────────────────────────────── */}
      <div className="shrink-0 border-b border-slate-200/90 bg-white px-3 sm:px-5 py-2 lg:py-0 lg:h-12 flex flex-col lg:flex-row lg:items-center justify-between gap-2">
        {/* Scenario Picker */}
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-slate-400 shrink-0 hidden sm:inline">
            Scenario
          </span>
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar min-w-0">
            {SCENARIOS.map((s) => {
              const active = s.id === endpoint;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    if (s.id !== endpoint) {
                      setEndpoint(s.id);
                      resetContextState();
                    }
                  }}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold transition-all flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 border ${
                    active
                      ? "bg-slate-900 text-white border-slate-900 shadow-xs"
                      : "bg-slate-50 text-slate-700 border-slate-200/80 hover:bg-slate-100"
                  }`}
                >
                  <span>{s.label}</span>
                  <span
                    className={`hidden xl:inline text-[11px] font-normal ${
                      active ? "text-slate-300" : "text-slate-400"
                    }`}
                  >
                    {s.ruleText}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* User Picker */}
        <div className="flex items-center gap-2 shrink-0 overflow-x-auto no-scrollbar">
          <span className="text-xs font-semibold text-slate-400 shrink-0 hidden sm:inline lg:hidden xl:inline">
            User
          </span>
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-lg">
            {USERS.map((u) => {
              const active = u.id === user;
              return (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    if (u.id !== user) {
                      setUser(u.id);
                      setMissions((prev) => ({ ...prev, switchedUser: true }));
                      resetContextState();
                    }
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer shrink-0 ${
                    active
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: u.color }}
                  />
                  {u.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── Main Single-Screen Workspace ────────────────────────────────── */}
      <main className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 lg:overflow-hidden">
        {/* ── Left 8 Cols: Unified Interactive Visual Pipeline ──────────── */}
        <section className="lg:col-span-8 min-h-0 flex flex-col p-3 sm:p-4 gap-3 lg:overflow-hidden">
          {/* Interactive Pipeline Canvas */}
          <div className="flex-1 min-h-0 rounded-2xl border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_12px_28px_-16px_rgba(15,23,42,0.12)] flex flex-col overflow-hidden relative">
            {/* Subtle top bar inside canvas */}
            <div className="min-h-10 py-2 sm:py-0 px-3 sm:px-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-bold text-slate-800">Live Simulation</span>
                <span className="text-slate-300 hidden sm:inline">·</span>
                <span className="text-slate-500 hidden sm:inline">
                  Watch requests travel from{" "}
                  <strong style={{ color: currentUser.color }}>{currentUser.label}</strong> through
                  the bucket
                </span>
              </div>
              <span
                className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full tabular-nums ${
                  isFull
                    ? "bg-emerald-50 text-emerald-700"
                    : isEmpty
                      ? "bg-rose-50 text-rose-700"
                      : "bg-amber-50 text-amber-700"
                }`}
              >
                {isFull
                  ? `Full (${capacity}/${capacity})`
                  : isEmpty
                    ? `Empty · next in ${formatDuration(secondsUntilNextToken)}`
                    : `Refilling · full in ${formatDuration(secondsUntilFull)}`}
              </span>
            </div>

            {/* Unified Animated Stage */}
            <div className="flex-1 min-h-0 relative lab-grid flex flex-col md:flex-row items-center justify-between gap-4 md:gap-2 px-4 xl:px-6 py-5 md:py-4 overflow-hidden">
              {/* SVG Pipe Layer behind nodes (desktop/tablet horizontal layout) */}
              <PipelineTracks packets={packets} gateFlash={gateFlash} />

              {/* LEFT NODE: User / Client */}
              <div className="relative z-10 flex flex-row md:flex-col items-center gap-3 md:gap-0 md:w-[116px] xl:w-[132px] shrink-0">
                <div
                  className="w-11 h-11 md:w-16 md:h-16 rounded-2xl border-2 flex items-center justify-center shadow-sm transition-transform duration-150 shrink-0"
                  style={{
                    backgroundColor: currentUser.bg,
                    borderColor: currentUser.color,
                    transform: gateFlash ? "scale(1.05)" : "scale(1)",
                  }}
                >
                  <span className="text-base md:text-xl font-bold" style={{ color: currentUser.color }}>
                    {currentUser.label[0]}
                  </span>
                </div>
                <div className="text-left md:text-center">
                  <p className="text-sm font-bold text-slate-900 md:mt-2">{currentUser.label}</p>
                  <p className="text-[11px] text-slate-500 leading-tight mt-0.5">
                    Sends requests
                  </p>
                </div>
              </div>

              {/* CENTER HERO: Refill Tap + Visual Token Coins Bucket */}
              <div className="relative z-10 flex flex-col items-center">
                {/* Animated Refill Faucet */}
                <div className="flex flex-col items-center mb-1">
                  <div className="px-3 py-1 rounded-full bg-white border border-slate-200 shadow-2xs text-[11px] font-semibold text-slate-700 flex items-center gap-2">
                    <span className="relative flex h-2 w-2">
                      <span
                        className={`inline-flex rounded-full h-2 w-2 ${
                          isFull ? "bg-emerald-400" : "bg-amber-400"
                        }`}
                      />
                    </span>
                    <span>Tap: +{scenario.refillPlain}</span>
                  </div>
                  <div className="h-6 w-6 flex items-start justify-center relative overflow-hidden">
                    <div className="w-1 h-2 bg-slate-300 rounded-b-xs" />
                    {!isFull && refillRate > 0 && (
                      <span
                        className="absolute top-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-amber-500 shadow-2xs"
                        style={{ animation: "dripDrop 1s ease-in infinite" }}
                      />
                    )}
                  </div>
                </div>

                {/* Bucket Container with 3D-feel Token Coins */}
                <TokenCoinsBucket
                  capacity={capacity}
                  wholeTokens={wholeTokens}
                  partialFraction={partialFraction}
                  isEmpty={isEmpty}
                />

                {/* Smooth Live Readout */}
                <div className="mt-2.5 text-center">
                  <p className="text-base font-bold text-slate-900 tabular-nums leading-none">
                    {wholeTokens}{" "}
                    <span className="text-xs font-medium text-slate-400">
                      / {capacity} tokens
                    </span>
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                    {isFull
                      ? `Ready for a burst of ${capacity}`
                      : `Next token in ${formatDuration(secondsUntilNextToken)}`}
                  </p>
                </div>
              </div>

              {/* RIGHT NODES: Y-Fork Outcomes (Allowed vs Blocked) */}
              <div className="relative z-10 grid grid-cols-2 md:flex md:flex-col md:justify-between gap-3 md:gap-0 w-full max-w-[320px] md:w-[136px] xl:w-[148px] md:h-[220px] shrink-0">
                {/* Top Outcome: Allowed -> API Server */}
                <div
                  className={`rounded-2xl border-2 px-3.5 py-3 bg-white shadow-xs transition-all ${
                    gateFlash === "allowed"
                      ? "border-emerald-500 bg-emerald-50/70 shadow-md"
                      : "border-emerald-200"
                  }`}
                  style={
                    gateFlash === "allowed"
                      ? { animation: "gatePop 320ms ease-out" }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between">
                    <span className="w-6 h-6 rounded-lg bg-emerald-500 text-white flex items-center justify-center">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M5 13l4 4L19 7"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                    <span className="text-lg font-bold text-emerald-700 tabular-nums">
                      {stats.allowed}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-900 mt-1.5">Allowed</p>
                  <p className="text-[11px] text-slate-500">Reaches API server</p>
                </div>

                {/* Bottom Outcome: Blocked -> Rejected */}
                <div
                  className={`rounded-2xl border-2 px-3.5 py-3 bg-white shadow-xs transition-all ${
                    gateFlash === "rejected"
                      ? "border-rose-500 bg-rose-50/70 shadow-md"
                      : "border-rose-200"
                  }`}
                  style={
                    gateFlash === "rejected"
                      ? { animation: "gatePop 320ms ease-out" }
                      : undefined
                  }
                >
                  <div className="flex items-center justify-between">
                    <span className="w-6 h-6 rounded-lg bg-rose-500 text-white flex items-center justify-center">
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M6 6l12 12M18 6L6 18"
                          stroke="currentColor"
                          strokeWidth="3"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                    <span className="text-lg font-bold text-rose-700 tabular-nums">
                      {stats.rejected}
                    </span>
                  </div>
                  <p className="text-xs font-bold text-slate-900 mt-1.5">Blocked</p>
                  <p className="text-[11px] text-slate-500">No tokens left</p>
                </div>
              </div>
            </div>

            {/* Tactile Action Playbar docked at bottom of canvas */}
            <div className="shrink-0 border-t border-slate-200/80 bg-slate-50/90 px-3 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={busyAction === "s1"}
                  onClick={() => void sendRequests(1, "s1")}
                  className="col-span-2 sm:col-span-1 h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-[0.98] text-white text-xs font-semibold shadow-xs transition-all cursor-pointer disabled:opacity-60"
                >
                  Send 1 Request
                </button>
                <button
                  type="button"
                  disabled={busyAction === "s5"}
                  onClick={() => void sendRequests(5, "s5")}
                  className="h-9 px-3.5 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.98] text-slate-800 border border-slate-200 text-xs font-semibold shadow-2xs transition-all cursor-pointer disabled:opacity-60"
                >
                  Burst 5
                </button>
                <button
                  type="button"
                  disabled={busyAction === "s20"}
                  onClick={() => void sendRequests(20, "s20")}
                  className="h-9 px-3.5 rounded-xl bg-white hover:bg-slate-100 active:scale-[0.98] text-slate-800 border border-slate-200 text-xs font-semibold shadow-2xs transition-all cursor-pointer disabled:opacity-60"
                >
                  Burst 20
                </button>
                <button
                  type="button"
                  onClick={() => setIsSpamming((v) => !v)}
                  className={`col-span-2 sm:col-span-1 h-9 px-3.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                    isSpamming
                      ? "bg-rose-600 border-rose-600 text-white hover:bg-rose-700 shadow-xs"
                      : "bg-white border-slate-200 text-slate-700 hover:bg-slate-100 shadow-2xs"
                  }`}
                >
                  {isSpamming ? "Stop Auto-Send" : "Auto-Send (5/s)"}
                </button>
              </div>

              <button
                type="button"
                disabled={busyAction === "reset"}
                onClick={() => void resetBucket()}
                className="w-full sm:w-auto h-9 px-3 rounded-xl text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
              >
                Refill to Full
              </button>
            </div>
          </div>

          {/* Interactive Beginner Discovery Missions */}
          <div className="shrink-0 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
            <MissionPill
              step="1"
              done={missions.sentFirst}
              title="Spend a token"
              hint="Click Send 1 Request to watch a gold token get used."
            />
            <MissionPill
              step="2"
              done={missions.hitLimit}
              title="Overflow the bucket"
              hint="Click Burst 20 to empty the bucket and trigger Blocked."
            />
            <MissionPill
              step="3"
              done={missions.switchedUser}
              title="Try another user"
              hint="Switch to Bob — his bucket is completely separate."
            />
          </div>
        </section>

        {/* ── Right 4 Cols: Plain-English Explainer + Live Feed ─────────── */}
        <aside className="lg:col-span-4 min-h-0 flex flex-col border-t lg:border-t-0 lg:border-l border-slate-200/90 bg-white lg:overflow-hidden">
          {/* Dynamic Plain-English "Why?" Card */}
          <div className="shrink-0 p-4 border-b border-slate-200/90">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                What Happened?
              </h2>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500">
                <span
                  className={`w-2 h-2 rounded-full ${
                    connected ? "bg-emerald-500" : "bg-rose-400"
                  }`}
                />
                {connected ? "Live" : "Offline"}
              </span>
            </div>

            <div
              className={`rounded-xl border p-3.5 transition-colors ${
                lastRecord === null
                  ? "bg-slate-50 border-slate-200/80"
                  : lastRecord.allowed
                    ? "bg-emerald-50/70 border-emerald-200"
                    : "bg-rose-50/70 border-rose-200"
              }`}
            >
              {lastRecord === null ? (
                <p className="text-xs text-slate-600 leading-relaxed">
                  A <strong className="text-slate-900">Token Bucket</strong> limits how fast a user
                  can call your API. Click <strong className="text-indigo-700">Send 1 Request</strong>{" "}
                  to see it in action!
                </p>
              ) : lastRecord.allowed ? (
                <p className="text-xs text-emerald-950 leading-relaxed">
                  <strong className="text-emerald-700">Allowed!</strong> {currentUser.label} had
                  tokens available, so <strong>1 token</strong> was spent and the request reached
                  the server. ({Math.floor(lastRecord.tokensRemaining)} left)
                </p>
              ) : (
                <p className="text-xs text-rose-950 leading-relaxed">
                  <strong className="text-rose-700">Blocked!</strong> {currentUser.label}&apos;s
                  bucket had <strong>0 tokens</strong>. The server protects itself by rejecting
                  extra requests for{" "}
                  <strong>
                    {lastRecord.retryAfterMs !== undefined
                      ? formatDuration(lastRecord.retryAfterMs / 1000)
                      : "a moment"}
                  </strong>
                  .
                </p>
              )}
            </div>

            {/* Clean Proportion Bar */}
            <div className="mt-3">
              <div className="flex justify-between text-[11px] font-semibold mb-1">
                <span className="text-emerald-700">{stats.allowed} Allowed</span>
                <span className="text-rose-700">{stats.rejected} Blocked</span>
              </div>
              <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
                <div
                  className="h-full bg-emerald-500 transition-all duration-200"
                  style={{ width: `${stats.count > 0 ? acceptPct : 0}%` }}
                />
                <div
                  className="h-full bg-rose-500 transition-all duration-200"
                  style={{ width: `${stats.count > 0 ? 100 - acceptPct : 0}%` }}
                />
              </div>
            </div>
          </div>

          {/* Scrollable Request Feed */}
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="h-9 shrink-0 px-4 border-b border-slate-100 flex items-center justify-between">
              <h2 className="text-xs font-bold text-slate-700">
                Recent Requests{" "}
                <span className="font-normal text-slate-400 tabular-nums">({log.length})</span>
              </h2>
              {log.length > 0 && (
                <button
                  type="button"
                  onClick={clearHistory}
                  className="text-xs font-medium text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>

            <div className="flex-1 min-h-0 max-h-72 lg:max-h-none overflow-y-auto divide-y divide-slate-100">
              {log.length === 0 ? (
                <div className="py-10 lg:py-0 lg:h-full flex flex-col items-center justify-center px-6 text-center">
                  <p className="text-xs font-semibold text-slate-600">No requests yet</p>
                  <p className="text-xs text-slate-400 mt-1 max-w-[26ch]">
                    Every request you send will show up here in real time.
                  </p>
                </div>
              ) : (
                log.map((rec) => <ActivityRow key={rec.id} record={rec} />)
              )}
            </div>
          </div>
        </aside>
      </main>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function PipelineTracks({
  packets,
  gateFlash,
}: {
  packets: FlyingPacket[];
  gateFlash: "allowed" | "rejected" | null;
}) {
  // Coordinates in a 800x320 normalized overlay SVG spanning the stage
  const incomingPath = "M 135 165 L 285 165";
  const allowPath = "M 515 150 C 575 150, 585 92, 650 92";
  const blockPath = "M 515 180 C 575 180, 585 232, 650 232";

  return (
    <svg
      viewBox="0 0 800 320"
      preserveAspectRatio="none"
      className="hidden md:block absolute inset-0 w-full h-full pointer-events-none"
      aria-hidden="true"
    >
      {/* Static pipe rails */}
      <path
        d={incomingPath}
        fill="none"
        stroke="#cbd5e1"
        strokeWidth="3"
        strokeDasharray="6 6"
        strokeLinecap="round"
      />
      <path
        d={allowPath}
        fill="none"
        stroke={gateFlash === "allowed" ? "#10b981" : "#bbf7d0"}
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d={blockPath}
        fill="none"
        stroke={gateFlash === "rejected" ? "#f43f5e" : "#fecdd3"}
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* Flying request dots */}
      {packets.map((pkt) => (
        <g key={pkt.id}>
          <circle
            r="6"
            fill="#4f46e5"
            style={{
              offsetPath: `path("${incomingPath}")`,
              animation: "packetIn 360ms cubic-bezier(0.22, 1, 0.36, 1) forwards",
            }}
          />
          <circle
            r="6.5"
            fill={pkt.allowed ? "#10b981" : "#f43f5e"}
            style={{
              offsetPath: `path("${pkt.allowed ? allowPath : blockPath}")`,
              animation: "packetIn 420ms cubic-bezier(0.22, 1, 0.36, 1) 260ms both",
            }}
          />
        </g>
      ))}
    </svg>
  );
}

function TokenCoinsBucket({
  capacity,
  wholeTokens,
  partialFraction,
  isEmpty,
}: {
  capacity: number;
  wholeTokens: number;
  partialFraction: number;
  isEmpty: boolean;
}) {
  const colsClass =
    capacity <= 2
      ? "grid-cols-2 gap-4"
      : capacity <= 10
        ? "grid-cols-5 gap-2"
        : "grid-cols-5 gap-1.5";

  const coinSize =
    capacity <= 2
      ? "w-13 h-13 text-sm"
      : capacity <= 10
        ? "w-9 h-9 text-xs"
        : "w-7 h-7 text-[10px]";

  // Render from top row to bottom row so tokens visually stack from the bottom up
  const slots = Array.from({ length: capacity }, (_, i) => i).reverse();

  return (
    <div
      className={`w-full max-w-[236px] rounded-b-3xl rounded-t-md border-x-[3px] border-b-[3px] border-t-0 px-3.5 py-3.5 transition-colors shadow-inner ${
        isEmpty
          ? "border-rose-300 bg-rose-50/50"
          : "border-slate-300 bg-slate-100/75"
      }`}
      role="img"
      aria-label={`${wholeTokens} of ${capacity} tokens in bucket`}
    >
      <div className={`grid ${colsClass} place-items-center`}>
        {slots.map((slotIndex) => {
          const isFilled = slotIndex < wholeTokens;
          const isCharging = slotIndex === wholeTokens && partialFraction > 0.01;

          return (
            <div
              key={slotIndex}
              className={`relative rounded-full overflow-hidden flex items-center justify-center font-bold transition-transform duration-150 ${coinSize} ${
                isFilled
                  ? "bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 border border-amber-500 shadow-[inset_0_1px_0_rgba(255,255,255,0.6),0_1px_2px_rgba(180,83,9,0.25)] scale-100"
                  : isCharging
                    ? "bg-amber-50 text-amber-700 border border-amber-300"
                    : "bg-white/75 text-slate-300 border border-dashed border-slate-300 scale-95"
              }`}
            >
              {isCharging && (
                <div
                  className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-amber-400 to-amber-300"
                  style={{ height: `${Math.round(partialFraction * 100)}%` }}
                />
              )}
              <span className="relative z-10">{isFilled ? "T" : ""}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MissionPill({
  step,
  done,
  title,
  hint,
}: {
  step: string;
  done: boolean;
  title: string;
  hint: string;
}) {
  return (
    <div
      className={`rounded-xl border px-3.5 py-2.5 flex items-start gap-2.5 transition-colors ${
        done ? "bg-emerald-50/70 border-emerald-200" : "bg-white border-slate-200/90"
      }`}
    >
      <span
        className={`w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5 ${
          done ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500"
        }`}
      >
        {done ? "✓" : step}
      </span>
      <div className="min-w-0">
        <p className={`text-xs font-bold ${done ? "text-emerald-900" : "text-slate-800"}`}>
          {title}
        </p>
        <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{hint}</p>
      </div>
    </div>
  );
}

function ActivityRow({ record }: { record: RequestRecord }) {
  const timeStr = new Date(record.timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

  return (
    <div
      className="px-4 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50/80 transition-colors"
      style={{ animation: "slideDown 160ms ease-out" }}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className={`px-2 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${
            record.allowed
              ? "bg-emerald-100 text-emerald-800"
              : "bg-rose-100 text-rose-800"
          }`}
        >
          {record.allowed ? "Allowed" : "Blocked"}
        </span>
        <span className="text-slate-600 truncate">
          {record.allowed
            ? `${Math.floor(record.tokensRemaining)} tokens left`
            : record.retryAfterMs !== undefined
              ? `Empty · wait ${formatDuration(record.retryAfterMs / 1000)}`
              : "Bucket empty"}
        </span>
      </div>
      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">{timeStr}</span>
    </div>
  );
}
