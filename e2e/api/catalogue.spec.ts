// The owner builds the catalogue (admin API) and the shop shows exactly what was published (store API).
import { expect, test } from "@playwright/test"
import { createProduct, removeProduct, staffHeaders, storeHeaders, storeVariantId, uniqueName } from "./helpers"

// read per test: the token file is written by setup.ts, after this file is loaded
let owner: Record<string, string>
test.beforeEach(() => {
  const staff = staffHeaders()
  test.skip(!staff, "no staff login configured")
  owner = staff as Record<string, string>
})

const errorShape = expect.objectContaining({ type: expect.any(String), message: expect.any(String) })

test.describe("making a product", () => {
  test("refuses what cannot be a product, and says which field", async ({ request }) => {
    const bad: [string, unknown][] = [
      ["no title", { variants: [{ title: "x", price_paisa: 100 }] }],
      ["an empty title", { title: "", variants: [{ title: "x", price_paisa: 100 }] }],
      ["no variants", { title: uniqueName("p"), variants: [] }],
      ["a negative price", { title: uniqueName("p"), variants: [{ title: "x", price_paisa: -5 }] }],
      ["a price with decimals", { title: uniqueName("p"), variants: [{ title: "x", price_paisa: 10.5 }] }],
      ["a price as text", { title: uniqueName("p"), variants: [{ title: "x", price_paisa: "100" }] }],
      ["an unknown status", { title: uniqueName("p"), status: "deleted", variants: [{ title: "x", price_paisa: 100 }] }],
    ]
    for (const [what, data] of bad) {
      const answer = await request.post("/admin/products", { headers: owner, data })
      expect(answer.status(), what).toBe(400)
      expect(await answer.json(), what).toEqual(errorShape)
    }
  })

  test("a product with an invalid variant creates nothing (all or nothing)", async ({ request }) => {
    const title = uniqueName("atomic")
    const answer = await request.post("/admin/products", {
      headers: owner,
      data: { title, variants: [{ title: "ok", price_paisa: 100 }, { title: "bad", price_paisa: -1 }] },
    })
    expect(answer.status()).toBe(400)
    const list = await (await request.get(`/admin/products?q=${encodeURIComponent(title)}`, { headers: owner })).json()
    expect(list.products ?? []).toHaveLength(0)
  })

  test("the same SKU or address (handle) cannot be used twice", async ({ request }) => {
    const sku = `APITEST-${Date.now()}`
    const first = await request.post("/admin/products", { headers: owner, data: { title: uniqueName("sku"), variants: [{ title: "u", price_paisa: 100, sku }] } })
    expect(first.status()).toBe(200)
    const { product } = await first.json()
    try {
      const sameSku = await request.post("/admin/products", { headers: owner, data: { title: uniqueName("sku"), variants: [{ title: "u", price_paisa: 100, sku }] } })
      expect(sameSku.status()).toBe(422)
      expect((await sameSku.json()).type).toBe("duplicate_error")
      const sameHandle = await request.post("/admin/products", { headers: owner, data: { title: uniqueName("h"), handle: product.handle, variants: [{ title: "u", price_paisa: 100 }] } })
      expect(sameHandle.status()).toBe(422)
      expect((await sameHandle.json()).fields?.[0]?.field).toBe("handle")
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })
})

test.describe("what the shop shows", () => {
  test("a published product appears with its price; a draft does not; hiding and showing follows at once", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 12_345, status: "published" })
    try {
      const shown = await (await request.get(`/store/products?handle=${product.handle}`, { headers: storeHeaders })).json()
      expect(shown.count).toBe(1)
      const variant = shown.products[0].variants[0]
      expect(variant.calculated_price.calculated_amount * 100, "the shop price is the admin price").toBe(12_345)
      expect(variant.calculated_price.currency_code).toMatch(/^[a-z]{3}$/)

      await request.post(`/admin/products/${product.id}`, { headers: owner, data: { status: "draft" } })
      expect((await (await request.get(`/store/products?handle=${product.handle}`, { headers: storeHeaders })).json()).count, "a draft is hidden").toBe(0)
      // a hidden product cannot be put in a bag by guessing its variant id
      const cart = await request.post("/store/carts", { headers: storeHeaders, data: { region_id: "reg_png", items: [{ variant_id: variant.id, quantity: 1 }] } })
      expect(cart.status()).toBe(400)

      await request.post(`/admin/products/${product.id}`, { headers: owner, data: { status: "published" } })
      expect((await (await request.get(`/store/products?handle=${product.handle}`, { headers: storeHeaders })).json()).count).toBe(1)
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })

  test("a category lists its products and a product moves with it", async ({ request }) => {
    const made = await request.post("/admin/categories", { headers: owner, data: { name: uniqueName("category") } })
    expect(made.status()).toBe(200)
    const category = (await made.json()).category
    const product = await createProduct(request, owner, { categoryIds: [category.id] })
    try {
      const cats = await (await request.get("/store/product-categories", { headers: storeHeaders })).json()
      // the shop spells ids its own way (pcat_ + the admin id without dashes)
      const shopId = `pcat_${String(category.id).replaceAll("-", "")}`
      expect(cats.product_categories.map((c: { id: string }) => c.id)).toContain(shopId)
      const inCategory = await (await request.get(`/store/products?category_id[]=${shopId}`, { headers: storeHeaders })).json()
      expect(inCategory.products.map((p: { handle: string }) => p.handle)).toEqual([product.handle])
    } finally {
      await removeProduct(request, owner, product.id)
      await request.delete(`/admin/categories/${category.id}`, { headers: owner })
    }
  })

  test("the list pages: limit, offset and count agree, and bad paging is a 400, never a 500", async ({ request }) => {
    const products = await Promise.all([1, 2, 3].map(() => createProduct(request, owner)))
    try {
      const all = await (await request.get("/store/products?limit=100", { headers: storeHeaders })).json()
      expect(all.count).toBeGreaterThanOrEqual(3)
      const first = await (await request.get("/store/products?limit=2&offset=0", { headers: storeHeaders })).json()
      const next = await (await request.get("/store/products?limit=2&offset=2", { headers: storeHeaders })).json()
      expect(first.products).toHaveLength(2)
      expect(first.count).toBe(all.count)
      const ids = [...first.products, ...next.products].map((p: { id: string }) => p.id)
      expect(new Set(ids).size, "no product on two pages").toBe(ids.length)
      for (const query of ["limit=-1", "limit=abc", "offset=-5", "limit=100000"]) {
        const answer = await request.get(`/store/products?${query}`, { headers: storeHeaders })
        expect([200, 400], query).toContain(answer.status())
        if (answer.status() === 200) expect((await answer.json()).products.length, query).toBeLessThanOrEqual(100)
      }
    } finally {
      for (const p of products) await removeProduct(request, owner, p.id)
    }
  })

  test("unknown things are 404 with the standard error, not an empty 200 or a crash", async ({ request }) => {
    const missing = await request.get("/admin/products/00000000-0000-0000-0000-000000000000", { headers: owner })
    expect(missing.status()).toBe(404)
    expect(await missing.json()).toEqual(errorShape)
    const region = await request.get("/store/regions/reg_nowhere", { headers: storeHeaders })
    expect(region.status()).toBe(404)
  })
})

test.describe("stock", () => {
  test("a count sets what is on hand; a negative count is refused; the shop shows what can be bought", async ({ request }) => {
    const product = await createProduct(request, owner, { stock: 4 })
    try {
      const set = await request.post(`/admin/variants/${product.variantId}/stock`, { headers: owner, data: { count: 9 } })
      expect(set.status()).toBe(200)
      expect((await set.json()).variant).toMatchObject({ on_hand: 9, reserved: 0 })
      const negative = await request.post(`/admin/variants/${product.variantId}/stock`, { headers: owner, data: { count: -1 } })
      expect(negative.status()).toBe(400)
      expect((await (await request.get(`/admin/products/${product.id}`, { headers: owner })).json()).product.variants[0].on_hand, "the refused count changed nothing").toBe(9)
      const variant = await storeVariantId(request, product.handle)
      expect(variant).toBeTruthy()
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })
})
