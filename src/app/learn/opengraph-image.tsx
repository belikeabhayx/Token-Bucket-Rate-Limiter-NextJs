import { renderOgCard } from "@/lib/og";

export const alt = "How Token Bucket Works — Visual Guide & Architecture";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function LearnOpenGraphImage() {
  return renderOgCard({
    badge: "Visual Guide & Architecture",
    title: "How Token Bucket Works",
    subtitle: "Lazy refill math, Fixed Window vs. Token Bucket, real-world presets, and clean architecture.",
    pills: ["Lazy Refill Math", "Atomic Lua Scripts", "Fail-Open / Closed"],
    visual: "learn",
  });
}
