import { defineConfig } from "vitest/config";
import path from "path";

/**
 * Vitest runs in Node, NOT inside Next.js's bundler pipeline.
 * We need to manually replicate the path alias (@/*) and tell Vitest
 * to use the Node test environment (not jsdom) for pure unit tests.
 *
 * For React component tests, switch `environment` to "jsdom" per test file
 * using the `@vitest-environment jsdom` docblock comment.
 */
export default defineConfig({
  test: {
    // Run tests in pure Node environment by default.
    // Our rate-limit algorithms don't need a DOM.
    environment: "node",

    // Include pattern — matches all test files anywhere in the project.
    include: ["src/**/*.{test,spec}.{ts,tsx}", "tests/**/*.{test,spec}.{ts,tsx}"],

    // Global test helpers (describe, it, expect) injected without imports.
    globals: true,

    // Disable concurrent file execution by default for correctness.
    // We'll enable concurrency only for stress/benchmark tests explicitly.
    pool: "forks",
  },
  resolve: {
    alias: {
      // Mirror the @/* alias from tsconfig.json so test imports work.
      "@": path.resolve(__dirname, "./src"),
    },
  },
});
