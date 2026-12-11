import { defineConfig } from "vitest/config";

// EXPRESS_MAJOR=5 runs the suite against the express5 dev dependency.
const express5 =
  process.env.EXPRESS_MAJOR === "5" ? [{ find: /^express(?=\/|$)/, replacement: "express5" }] : [];

export default defineConfig({
  resolve: { alias: express5 },
  test: {
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/**/*.test.ts"],
      thresholds: {
        lines: 90,
        functions: 90,
        branches: 85,
        statements: 90,
      },
    },
  },
});
