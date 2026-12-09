// Two kinds of JavaScript tests (the Rust server has its own: `pnpm server:check`; browser tests: `pnpm test:e2e`).
//   unit: `pnpm test`     src/**/*.test.ts(x)   no database, no network: fast, runs inside `pnpm check`
//   db:   `pnpm test:db`  tests/db/**           a real PostgreSQL made by the Rust migrations (database `shop_test`)
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      // longer names first: the first matching alias wins
      "server-only": here("./tests/setup/server-only.ts"),
      "@": here("./src"),
    },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.{ts,tsx}"],
          setupFiles: [here("./tests/setup/dom.ts")],
        },
      },
      {
        extends: true,
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts"],
          // one database, one file at a time
          fileParallelism: false,
          testTimeout: 20_000,
        },
      },
    ],
  },
})
