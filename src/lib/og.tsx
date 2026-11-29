import { ImageResponse } from "next/og";

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_CONTENT_TYPE = "image/png" as const;

export interface OgCardOptions {
  badge: string;
  title: string;
  subtitle: string;
  pills: readonly string[];
  visual: "bucket" | "learn" | "about";
}

function BucketVisual() {
  const row1 = [true, true, false, false, false];
  const row2 = [true, true, true, true, false];

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: 340,
        gap: 18,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 10,
          padding: "20px 22px",
          borderRadius: "8px 8px 28px 28px",
          borderLeft: "4px solid #cbd5e1",
          borderRight: "4px solid #cbd5e1",
          borderBottom: "4px solid #cbd5e1",
          backgroundColor: "#f1f5f9",
        }}
      >
        <div style={{ display: "flex", gap: 10 }}>
          {row1.map((filled, idx) => (
            <div
              key={idx}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 44,
                height: 44,
                borderRadius: 9999,
                backgroundColor: filled ? "#fbbf24" : "#ffffff",
                border: filled ? "2px solid #d97706" : "2px dashed #cbd5e1",
                color: "#78350f",
                fontSize: 16,
                fontWeight: 700,
              }}
            >
              {filled ? "T" : ""}
            </div>
          ))}
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          {row2.map((filled, idx) => (
            <div
              key={idx}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                width: 44,
                height: 44,
                borderRadius: 9999,
                backgroundColor: filled ? "#fbbf24" : "#ffffff",
                border: filled ? "2px solid #d97706" : "2px dashed #cbd5e1",
                color: "#78350f",
                fontSize: 16,
                fontWeight: 700,
              }}
            >
              {filled ? "T" : ""}
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 12 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 14px",
            borderRadius: 12,
            backgroundColor: "#ecfdf5",
            border: "1px solid #a7f3d0",
            color: "#065f46",
            fontSize: 15,
            fontWeight: 700,
          }}
        >
          Allowed · 200
        </div>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            padding: "8px 14px",
            borderRadius: 12,
            backgroundColor: "#fff1f2",
            border: "1px solid #fecdd3",
            color: "#9f1239",
            fontSize: 15,
            fontWeight: 700,
          }}
        >
          Blocked · 429
        </div>
      </div>
    </div>
  );
}

function LearnVisual() {
  const layers = ["UI & SSE", "API Routes", "RateLimitService", "TokenBucket Core", "Memory / Redis Lua"];

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 360,
        gap: 14,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          padding: "18px 20px",
          borderRadius: 16,
          backgroundColor: "#0f172a",
          color: "#f8fafc",
          gap: 8,
          fontSize: 15,
        }}
      >
        <div style={{ display: "flex", color: "#94a3b8", fontSize: 12, fontWeight: 700 }}>
          LAZY REFILL FORMULA
        </div>
        <div style={{ display: "flex", color: "#e2e8f0" }}>
          elapsed = max(0, now - lastRefillAt)
        </div>
        <div style={{ display: "flex", color: "#fde047" }}>
          tokens = min(cap, tokens + elapsed * rate)
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {layers.map((layer) => (
          <div
            key={layer}
            style={{
              display: "flex",
              padding: "7px 12px",
              borderRadius: 10,
              backgroundColor: "#f8fafc",
              border: "1px solid #cbd5e1",
              color: "#334155",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {layer}
          </div>
        ))}
      </div>
    </div>
  );
}

function AboutVisual() {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        width: 340,
        padding: "28px 24px",
        borderRadius: 24,
        backgroundColor: "#f8fafc",
        border: "1px solid #e2e8f0",
        gap: 14,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          width: 84,
          height: 84,
          borderRadius: 22,
          backgroundColor: "#0f172a",
          color: "#ffffff",
          fontSize: 32,
          fontWeight: 700,
        }}
      >
        AC
      </div>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 4,
        }}
      >
        <div style={{ display: "flex", fontSize: 22, fontWeight: 700, color: "#0f172a" }}>
          Abhay Chauhan
        </div>
        <div style={{ display: "flex", fontSize: 14, color: "#475569" }}>
          Chrome Extension &amp; Next.js Engineer
        </div>
      </div>
      <div
        style={{
          display: "flex",
          padding: "8px 16px",
          borderRadius: 9999,
          backgroundColor: "#0f172a",
          color: "#ffffff",
          fontSize: 15,
          fontWeight: 600,
        }}
      >
        abhxy.com
      </div>
    </div>
  );
}

export function renderOgCard(opts: OgCardOptions): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: "#f6f6f3",
          padding: 36,
          fontFamily: "sans-serif",
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            width: "100%",
            height: "100%",
            backgroundColor: "#ffffff",
            borderRadius: 28,
            border: "1px solid #e2e8f0",
            padding: "42px 48px",
          }}
        >
          {/* Top Brand Bar */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 38,
                  height: 38,
                  borderRadius: 10,
                  backgroundColor: "#4f46e5",
                  color: "#fde047",
                  fontSize: 18,
                  fontWeight: 800,
                }}
              >
                T
              </div>
              <div style={{ display: "flex", fontSize: 22, fontWeight: 700, color: "#0f172a" }}>
                Rate Limiter Lab
              </div>
            </div>

            <div
              style={{
                display: "flex",
                padding: "8px 16px",
                borderRadius: 9999,
                backgroundColor: "#eef2ff",
                border: "1px solid #c7d2fe",
                color: "#3730a3",
                fontSize: 16,
                fontWeight: 700,
              }}
            >
              {opts.badge}
            </div>
          </div>

          {/* Center Content + Visual */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 36,
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                flex: 1,
                gap: 18,
              }}
            >
              <div
                style={{
                  display: "flex",
                  fontSize: 54,
                  fontWeight: 800,
                  lineHeight: 1.08,
                  letterSpacing: "-0.02em",
                  color: "#0f172a",
                }}
              >
                {opts.title}
              </div>
              <div
                style={{
                  display: "flex",
                  fontSize: 24,
                  lineHeight: 1.4,
                  color: "#475569",
                }}
              >
                {opts.subtitle}
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 6 }}>
                {opts.pills.map((pill) => (
                  <div
                    key={pill}
                    style={{
                      display: "flex",
                      padding: "8px 14px",
                      borderRadius: 10,
                      backgroundColor: "#f1f5f9",
                      color: "#334155",
                      fontSize: 16,
                      fontWeight: 600,
                    }}
                  >
                    {pill}
                  </div>
                ))}
              </div>
            </div>

            {opts.visual === "bucket" && <BucketVisual />}
            {opts.visual === "learn" && <LearnVisual />}
            {opts.visual === "about" && <AboutVisual />}
          </div>

          {/* Footer Strip */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              paddingTop: 18,
              borderTop: "1px solid #f1f5f9",
              fontSize: 18,
              color: "#64748b",
            }}
          >
            <div style={{ display: "flex" }}>Built by Abhay Chauhan</div>
            <div style={{ display: "flex", fontWeight: 700, color: "#0f172a" }}>abhxy.com</div>
          </div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}
