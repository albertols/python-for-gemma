import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "packages/*/src/**/*.test.ts",
      "apps/*/src/**/*.test.{ts,tsx}",
      "fixtures/src/**/*.test.ts",
      "scripts/**/*.test.ts",
    ],
  },
});
