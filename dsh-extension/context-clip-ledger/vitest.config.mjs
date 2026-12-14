// vitest.config.mjs
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    setupFiles: ["test/setup-env.ts"],
    environment: "node",
    globals: true,
    testTimeout: 30000,
  },
});

