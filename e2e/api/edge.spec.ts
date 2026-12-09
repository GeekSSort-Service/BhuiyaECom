// The same API as a browser reaches it: through nginx, under /api (nginx drops the prefix before the Rust server sees it).
// Few requests only: nginx allows about 10 a second per address.
import { expect, test } from "@playwright/test"
import { storeHeaders } from "./helpers"

const site = process.env.E2E_BASE_URL ?? "http://localhost:8088"

// a trailing slash and paths without a leading one: "/x" would drop the /api part of the base address
test.use({ baseURL: `${site}/api/` })

test.describe("through nginx", () => {
  test.skip(process.env.API_EDGE === "off", "no nginx in this run (CI starts the Rust server alone)")

  test("/api reaches the Rust server and answers the same as the server does", async ({ request, playwright }) => {
    const viaNginx = await request.get("store/regions", { headers: storeHeaders })
    const direct = await (await playwright.request.newContext({ baseURL: process.env.API_URL ?? "http://127.0.0.1:9100" })).get("/store/regions", { headers: storeHeaders })
    expect(viaNginx.status()).toBe(200)
    expect(await viaNginx.json()).toEqual(await direct.json())
  })

  test("every answer carries the safety headers and a request id", async ({ request }) => {
    for (const path of ["store/regions", "admin/me", "health", "no-such-route"]) {
      const answer = await request.get(path, { headers: storeHeaders })
      const headers = answer.headers()
      expect(headers["x-content-type-options"], path).toBe("nosniff")
      expect(headers["referrer-policy"], path).toBeTruthy()
      expect(headers["x-frame-options"], path).toBeTruthy()
      expect(headers["x-request-id"], path).toMatch(/^[0-9a-f]{16,}$/)
      expect(headers["server"] ?? "", `${path}: no version number in the Server header`).not.toMatch(/\d/)
    }
  })

  test("the Next.js health and readiness answers are reachable next to the Rust API", async ({ request }) => {
    expect((await request.get("health")).status()).toBe(200)
    const ready = await request.get("ready")
    expect(ready.status()).toBe(200)
    expect(await ready.json()).toEqual({ status: "ready", postgres: "ok", redis: "ok" })
  })

  // This one is OFF unless you ask (API_EDGE_LIMITS=on): it uses up nginx's sign-in limit for this address for a minute, and
  // the browser sign-in tests (`pnpm test:e2e`) run right after would then fail with 429.
  test("the sign-in is limited per address, and a refused one says so in the standard error shape", async ({ request }) => {
    test.skip(process.env.API_EDGE_LIMITS !== "on", "opt in with API_EDGE_LIMITS=on: it uses up the sign-in limit for a minute")
    // nginx lets a few tries a minute through, then answers 429. Uses an e-mail nobody has, so no real account is counted.
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) {
      const answer = await request.post("admin/login", { data: { email: "nobody-edge@example.com", password: "wrong-password-1" } })
      statuses.push(answer.status())
      if (answer.status() === 429) expect(answer.headers()["content-type"] ?? "").toBeTruthy()
    }
    expect(statuses).toContain(429)
    expect(statuses.every((s) => s === 401 || s === 429), statuses.join(",")).toBe(true)
  })
})
