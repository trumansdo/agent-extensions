// drizzle.config.ts —— Drizzle Kit 配置（node:sqlite）

import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./ts-core/schema.ts",
  out: "./drizzle",
  dbCredentials: {
    url: "./clip_ledger.db",
  },
});
