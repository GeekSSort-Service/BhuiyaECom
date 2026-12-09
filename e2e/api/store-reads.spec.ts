// The public pages' data. Every read answers with JSON, needs the shop's key, and never fails with a 5xx on an empty shop.
import { expect, test } from "@playwright/test"
import { storeHeaders } from "./helpers"

// public reads from server/openapi/store-phase1.yaml that need no other id
const reads = [
  "/store/regions",
  "/store/products?limit=2",
  "/store/product-categories",
  "/store/collections",
  "/store/product-tags",
  "/store/shipping-options",
  "/store/payment-providers",
  "/store/banners",
  "/store/popups",
  "/store/bundles",
  "/store/blog-posts",
  "/store/kc/delivery",
  "/store/kc/tax",
  "/store/kc/shop-details",
  "/store/kc/display",
  "/store/kc/product-page",
  "/store/kc/popular",
  "/store/reviews/summary",
]

test.describe("public reads", () => {
  test("each one is JSON and never a 5xx with the key", async ({ request }) => {
    const bad: string[] = []
    for (const path of reads) {
      const answer = await request.get(path, { headers: storeHeaders })
      const json = (answer.headers()["content-type"] ?? "").includes("json")
      // 400 is allowed for a read that needs a parameter (a cart id, a product id); 5xx and non-JSON are not
      if (answer.status() >= 500 || !json || (answer.status() >= 400 && answer.status() !== 400)) bad.push(`${path} -> ${answer.status()}`)
    }
    expect(bad).toEqual([])
  })

  test("without the shop's key every store read is refused the same way", async ({ request }) => {
    const bad: string[] = []
    for (const path of reads) {
      const answer = await request.get(path)
      const body = await answer.json().catch(() => null)
      if (answer.status() !== 400 || !/publishable/i.test(body?.message ?? "")) bad.push(`${path} -> ${answer.status()}`)
    }
    expect(bad).toEqual([])
  })

  test("a wrong key is refused too", async ({ request }) => {
    const answer = await request.get("/store/regions", { headers: { "x-publishable-api-key": "pk_not_the_key" } })
    expect(answer.status()).toBeGreaterThanOrEqual(400)
    expect(answer.status()).toBeLessThan(500)
  })

  test("the shop's region and currency are consistent", async ({ request }) => {
    const { regions } = await (await request.get("/store/regions", { headers: storeHeaders })).json()
    expect(regions.length).toBeGreaterThan(0)
    for (const region of regions) {
      expect(region.currency_code).toMatch(/^[a-z]{3}$/)
      expect(Intl.supportedValuesOf("currency")).toContain(region.currency_code.toUpperCase())
      expect(region.countries.length).toBeGreaterThan(0)
    }
    const { shipping_options: options } = await (await request.get("/store/shipping-options", { headers: storeHeaders })).json().catch(() => ({ shipping_options: [] }))
    for (const option of options ?? []) expect(Number.isInteger(option.amount) || typeof option.amount === "number").toBe(true)
  })

  test("a product page has what the page draws: id, title, handle, variants with a price", async ({ request }) => {
    const { products } = await (await request.get("/store/products?limit=5", { headers: storeHeaders })).json()
    for (const p of products) {
      expect(p).toMatchObject({ id: expect.any(String), title: expect.any(String), handle: expect.any(String) })
      expect(p.variants.length).toBeGreaterThan(0)
      for (const v of p.variants) expect(v.calculated_price.calculated_amount).toBeGreaterThanOrEqual(0)
    }
  })
})
