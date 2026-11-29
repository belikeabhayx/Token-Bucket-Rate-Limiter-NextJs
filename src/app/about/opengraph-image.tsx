import { renderOgCard } from "@/lib/og";

export const alt = "Abhay Chauhan — Creator of Rate Limiter Lab";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function AboutOpenGraphImage() {
  return renderOgCard({
    badge: "Creator",
    title: "Abhay Chauhan",
    subtitle: "Manifest V3 Chrome Extension & Next.js Full-Stack Engineer building open-source developer tools.",
    pills: ["abhxy.com", "Borderly v2.0", "Next.js & TypeScript"],
    visual: "about",
  });
}
