export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ??
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "http://localhost:3000");

export const SITE_CONFIG = {
  name: "Rate Limiter Lab",
  title: "Token Bucket — Interactive Rate Limiter Lab",
  description:
    "An interactive, beginner-friendly visual simulator and production TypeScript implementation of the Token Bucket rate-limiting algorithm with Next.js, LRU memory storage, and atomic Redis Lua scripts.",
  url: SITE_URL,
  author: {
    name: "Abhay Chauhan",
    url: "https://abhxy.com",
    twitter: "@belikeabhayx",
    github: "https://github.com/belikeabhayx",
    linkedin: "https://www.linkedin.com/in/belikeabhayx",
  },
  keywords: [
    "Token Bucket",
    "Rate Limiter",
    "Rate Limiting Algorithm",
    "Interactive Visualizer",
    "Lazy Refill",
    "Redis Lua Script",
    "Next.js",
    "TypeScript",
    "API Rate Limiting",
    "System Design",
    "Abhay Chauhan",
  ],
} as const;

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
