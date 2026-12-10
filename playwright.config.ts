// Browser tests (`pnpm test:e2e`). They drive the whole stack through nginx, exactly as a customer or staff member would,
// so start it first: `pnpm infra:up` and `pnpm dev` (or `pnpm app:up`).
//   E2E_BASE_URL            where the site is (default http://localhost:8088, the nginx port)
//   E2E_OWNER_EMAIL / _PASSWORD   a staff login for the sign-in tests; those tests are skipped without it. Locally they are
//                           read from .env.dev-owner (git-ignored). Never use a real shop's login.
// API tests (`pnpm test:api`, e2e/api/): plain HTTP, no browser, straight at the Rust server (API_URL, default
// http://127.0.0.1:9100, so nginx's rate limit does not get in the way; e2e/api/edge.spec.ts goes through nginx). They need
// `pnpm infra:up` and the staff login above; they create their own "apitest" data and remove it again.
// Locally the installed Google Chrome is used (no download); in CI (CI=true) Playwright's own Chromium.
import { existsSync } from "node:fs"
import { defineConfig, devices } from "@playwright/test"

if (existsSync(".env.dev-owner")) process.loadEnvFile(".env.dev-owner")
if (process.env.DEV_OWNER_EMAIL) process.env.E2E_OWNER_EMAIL ??= process.env.DEV_OWNER_EMAIL
if (process.env.DEV_OWNER_PASSWORD) process.env.E2E_OWNER_PASSWORD ??= process.env.DEV_OWNER_PASSWORD

const channel = process.env.CI ? undefined : "chrome"
const apiUrl = process.env.API_URL ?? "http://127.0.0.1:9100"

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
    // customers shop on phones first: the phone project comes with the desktop one. The widths are the ones in RULES.md section 6
    // (1568 px and 390 px). They depend on api-setup only to get the staff token it keeps, so shop tests can make their own
    // products through the admin API (the sign-in is rate limited, so it happens once).
    { name: "desktop", testIgnore: "api/**", dependencies: ["api-setup"], use: { ...devices["Desktop Chrome"], viewport: { width: 1568, height: 900 }, channel } },
    { name: "phone", testIgnore: "api/**", dependencies: ["api-setup"], use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, channel } },
    // signs in once and keeps the token for the API tests (the sign-in is rate limited)
    { name: "api-setup", testMatch: "api/setup.ts", use: { baseURL: apiUrl } },
    { name: "api", testMatch: "api/*.spec.ts", dependencies: ["api-setup"], use: { baseURL: apiUrl } },
  ],
})
