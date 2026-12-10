// Two kinds of JavaScript tests (the Rust server has its own: `pnpm server:check`; browser tests: `pnpm test:e2e`).
//   unit: `pnpm test`     src/**/*.test.ts(x), scripts/**/*.test.mjs   no database, no network: fast, runs inside `pnpm check`
//   db:   `pnpm test:db`  tests/db/**           a real PostgreSQL made by the Rust migrations (database `shop_test`)
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"
import path from 'node:path';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';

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
          include: ["src/**/*.test.{ts,tsx}", "scripts/**/*.test.mjs"],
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
      {
        extends: true,
        plugins: [
          // The plugin will run tests for the stories defined in your Storybook config
          // See options at: https://storybook.js.org/docs/next/writing-tests/integrations/vitest-addon#storybooktest
          storybookTest({ configDir: path.join(import.meta.dirname, '.storybook') }),
        ],
        test: {
          name: 'storybook',
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({}),
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
  },
})
