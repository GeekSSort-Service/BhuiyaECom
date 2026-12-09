// Browser tests (`pnpm test:e2e`). They drive the whole stack through nginx, exactly as a customer or staff member would,
// so start it first: `pnpm infra:up` and `pnpm dev` (or `pnpm app:up`).
//   E2E_BASE_URL            where the site is (default http://localhost:8088, the nginx port)
//   E2E_OWNER_EMAIL / _PASSWORD   a staff login for the sign-in tests; those tests are skipped without it. Locally they are
//                           read from .env.dev-owner (git-ignored). Never use a real shop's login.
// Locally the installed Google Chrome is used (no download); in CI (CI=true) Playwright's own Chromium.
import { existsSync } from "node:fs"
import { defineConfig, devices } from "@playwright/test"

if (existsSync(".env.dev-owner")) process.loadEnvFile(".env.dev-owner")
if (process.env.DEV_OWNER_EMAIL) process.env.E2E_OWNER_EMAIL ??= process.env.DEV_OWNER_EMAIL
if (process.env.DEV_OWNER_PASSWORD) process.env.E2E_OWNER_PASSWORD ??= process.env.DEV_OWNER_PASSWORD

const channel = process.env.CI ? undefined : "chrome"

export default defineConfig({
  testDir: "./e2e",
  outputDir: "./test-results",
  // the sign-in is rate limited by nginx (5 a minute per address): tests that sign in must not run side by side
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:8088",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Papua New Guinea: the shop's day and times (UTC+10, no daylight saving)
    timezoneId: "Pacific/Port_Moresby",
    locale: "en-US",
  },
  projects: [
    // customers shop on phones first: the phone project comes with the desktop one
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel } },
    { name: "phone", use: { ...devices["Pixel 7"], channel } },
  ],
})
