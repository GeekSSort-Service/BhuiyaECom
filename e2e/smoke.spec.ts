// The stack answers, end to end, through nginx: pages, the Next.js routes, and the Rust API behind /api.
import { expect, test } from "@playwright/test"

test.describe("site and health", () => {
  test("the home page is served with the brand as its heading", async ({ page }) => {
    const answer = await page.goto("/")
    expect(answer?.status()).toBe(200)
    await expect(page.getByRole("heading", { level: 1, name: "BhuiyaECom" })).toBeVisible()
  })

  test("every response carries a request id from nginx (traces start there)", async ({ request }) => {
    const answer = await request.get("/api/health")
    expect(answer.headers()["x-request-id"]).toMatch(/^[0-9a-f]{32}$/)
  })

  test("/api/health says ok", async ({ request }) => {
    const answer = await request.get("/api/health")
    expect(answer.status()).toBe(200)
    expect(await answer.json()).toEqual({ status: "ok" })
  })

  test("/api/ready says PostgreSQL and Redis are both up", async ({ request }) => {
    const answer = await request.get("/api/ready")
    expect(answer.status()).toBe(200)
    expect(await answer.json()).toEqual({ status: "ready", postgres: "ok", redis: "ok" })
  })
})

test.describe("the Rust API behind /api (the /api prefix is dropped by nginx)", () => {
  test("the store refuses a call without the publishable key", async ({ request }) => {
    const answer = await request.get("/api/store/regions")
    expect(answer.status()).toBe(400)
    expect((await answer.json()).message).toMatch(/publishable/i)
  })

  test("the store names a real currency for each region when the key is sent", async ({ request }) => {
    const answer = await request.get("/api/store/regions", {
      headers: { "x-publishable-api-key": process.env.PUBLISHABLE_KEY ?? "pk_local_development" },
    })
    expect(answer.status()).toBe(200)
    const { regions } = await answer.json()
    expect(regions.length).toBeGreaterThan(0)
    for (const region of regions) expect(Intl.supportedValuesOf("currency")).toContain(String(region.currency_code).toUpperCase())
  })

  test("admin calls without a sign-in are refused", async ({ request }) => {
    for (const path of ["/api/admin/me", "/api/admin/orders", "/api/admin/products"]) {
      expect((await request.get(path)).status(), path).toBe(401)
    }
  })

  test("a wrong password is refused and gives no token", async ({ request }, testInfo) => {
    // an API answer does not depend on the device, and nginx allows only 6 sign-in calls at once (5 a minute, burst 5): spend them once
    test.skip(testInfo.project.name !== "desktop", "same check on desktop; the sign-in is rate limited")
    const answer = await request.post("/api/admin/login", {
      data: { email: "nobody@example.invalid", password: "wrong-password" },
    })
    expect(answer.status()).toBe(401)
    expect(await answer.text()).not.toMatch(/token/i)
  })
})
