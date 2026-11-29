import { renderOgCard } from "@/lib/og";

export const alt = "Token Bucket — Interactive Rate Limiter Lab";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return renderOgCard({
    badge: "Interactive Simulator",
    title: "Token Bucket Rate Limiter",
    subtitle: "Watch tokens drain, refill lazily at 60fps, and protect APIs from traffic bursts.",
    pills: ["Visual Pipeline", "LRU Memory & Redis Lua", "49 Unit Tests"],
    visual: "bucket",
  });
}
