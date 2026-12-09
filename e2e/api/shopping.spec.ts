// What a shopper does before and after the order: finding things, keeping a bag, asking to be told when an item is back,
// writing a review, tracking an order. (The order itself is in checkout.spec.ts.) The products here are made by the test
// and removed after, with a title no other product has, so a search for it finds exactly what the test put there.
import { expect, test } from "@playwright/test"
import { cancelOrder, createProduct, readyCart, removeProduct, shopper, staffHeaders, storeHeaders, storeVariantId, uniqueName } from "./helpers"
import { SHOP } from "./fixtures"

let owner: Record<string, string>
test.beforeEach(() => {
  const staff = staffHeaders()
  test.skip(!staff, "no staff login configured")
  owner = staff as Record<string, string>
})

const find = async (request: Parameters<typeof createProduct>[0], query: string) => {
  const answer = await request.get(`/store/products?${query}`, { headers: storeHeaders })
  expect(answer.status(), query).toBe(200)
  return (await answer.json()) as { products: Array<{ id: string; handle: string; title: string }>; count: number }
}

test.describe("finding products", () => {
  test("a search matches the title in any case, a part of a word, and the SKU; a miss is an empty list, not an error", async ({ request }) => {
    const word = `zq${Date.now().toString(36)}`
    const sku = `SKU-${word.toUpperCase()}`
    const product = await createProduct(request, owner, { title: `Apitest ${word} Basmati`, sku })
    const other = await createProduct(request, owner, {})
    try {
      for (const q of [word, word.toUpperCase(), word.slice(1, -1), sku.toLowerCase()]) {
        const found = await find(request, `q=${encodeURIComponent(q)}`)
        expect(found.products.map((p) => p.handle), `q=${q}`).toEqual([product.handle])
        expect(found.count).toBe(1)
      }
      const none = await find(request, `q=${encodeURIComponent(`no-such-thing-${Date.now()}`)}`)
      expect(none).toMatchObject({ products: [], count: 0 })
    } finally {
      await removeProduct(request, owner, product.id)
      await removeProduct(request, owner, other.id)
    }
  })

  test("search words are plain text: wildcards, quotes and tags match nothing and break nothing", async ({ request }) => {
    for (const q of ["%", "_", "%_%", "'; DROP TABLE products;--", "<script>alert(1)</script>", "\\", "a".repeat(5_000)]) {
      const answer = await request.get(`/store/products?q=${encodeURIComponent(q)}`, { headers: storeHeaders })
      expect(answer.status(), q.slice(0, 20)).toBeLessThan(500)
      expect(answer.headers()["content-type"]).toContain("application/json")
    }
    const everything = (await find(request, "limit=1")).count
    const percent = (await find(request, `q=${encodeURIComponent("%")}`)).count
    expect(percent, "a '%' is looked for as a letter, it does not match everything").toBeLessThan(everything || 1)
  })

  test("a category filter keeps only that category; an unknown category gives nothing; newest first, and oldest first on request", async ({ request }) => {
    const made = await request.post("/admin/categories", { headers: owner, data: { name: uniqueName("category") } })
    expect(made.status(), await made.text()).toBe(200)
    const category = (await made.json()).category
    const storeCategoryId = `pcat_${String(category.id).replace(/-/g, "")}`
    const inside = await createProduct(request, owner, { categoryIds: [category.id] })
    const outside = await createProduct(request, owner, {})
    try {
      const found = await find(request, `category_id[]=${storeCategoryId}`)
      expect(found.products.map((p) => p.handle)).toEqual([inside.handle])
      expect((await find(request, `category_id[]=pcat_${"0".repeat(32)}`)).count).toBe(0)
      const newest = (await find(request, "order=-created_at&limit=100")).products.map((p) => p.handle)
      const oldest = (await find(request, "order=created_at&limit=100")).products.map((p) => p.handle)
      if (newest.length > 1) expect(newest.indexOf(outside.handle), "the newer product comes first by default").toBeLessThan(newest.indexOf(inside.handle))
      if (oldest.length > 1) expect(oldest.indexOf(inside.handle)).toBeLessThan(oldest.indexOf(outside.handle))
      expect((await request.get("/store/products?order=price", { headers: storeHeaders })).status(), "an order the server does not offer").toBe(400)
    } finally {
      await removeProduct(request, owner, inside.id)
      await removeProduct(request, owner, outside.id)
      await request.delete(`/admin/categories/${category.id}`, { headers: owner })
    }
  })

  test("a page is at most 100 products, and 'count' is the total", async ({ request }) => {
    const page = await find(request, "limit=1000")
    expect(page.products.length).toBeLessThanOrEqual(100)
    expect(page.count).toBeGreaterThanOrEqual(page.products.length)
  })
})

test.describe("the bag", () => {
  test("it is kept: reading it later gives the same lines and total; a line can be removed two ways", async ({ request }) => {
    const a = await createProduct(request, owner, { pricePaisa: 10_000, stock: 9 })
    const b = await createProduct(request, owner, { pricePaisa: 5_000, stock: 9 })
    try {
      const headers = shopper()
      const cartId = await readyCart(request, (await storeVariantId(request, a.handle))!, 2, headers)
      const added = await request.post(`/store/carts/${cartId}/line-items`, { headers, data: { variant_id: (await storeVariantId(request, b.handle))!, quantity: 1 } })
      expect(added.status()).toBe(200)
      const later = (await (await request.get(`/store/carts/${cartId}`, { headers })).json()).cart
      expect(later.items).toHaveLength(2)
      expect(later.total, "2 x 100 + 1 x 50 + delivery").toBe(250 + SHOP.deliveryPaisa / 100)
      const [first, second] = later.items as Array<{ id: string }>
      const byZero = await request.post(`/store/carts/${cartId}/line-items/${first.id}`, { headers, data: { quantity: 0 } })
      expect((await byZero.json()).cart.items).toHaveLength(1)
      const byDelete = await request.delete(`/store/carts/${cartId}/line-items/${second.id}`, { headers })
      expect(byDelete.status()).toBe(200)
      expect((await (await request.get(`/store/carts/${cartId}`, { headers })).json()).cart.items, "an empty bag").toHaveLength(0)
    } finally {
      await removeProduct(request, owner, a.id)
      await removeProduct(request, owner, b.id)
    }
  })

  test("an order with two different items holds stock for both, and cancelling frees both", async ({ request }) => {
    const a = await createProduct(request, owner, { pricePaisa: 10_000, stock: 4 })
    const b = await createProduct(request, owner, { pricePaisa: 5_000, stock: 4 })
    let orderId: string | undefined
    try {
      const headers = shopper()
      const cartId = await readyCart(request, (await storeVariantId(request, a.handle))!, 2, headers)
      await request.post(`/store/carts/${cartId}/line-items`, { headers, data: { variant_id: (await storeVariantId(request, b.handle))!, quantity: 3 } })
      const placed = await request.post(`/store/carts/${cartId}/complete`, { headers })
      expect(placed.status()).toBe(200)
      const order = (await placed.json()).order
      expect(order.total).toBe(200 + 150 + SHOP.deliveryPaisa / 100)
      orderId = (await (await request.get(`/admin/orders?q=${order.display_id}`, { headers: owner })).json()).orders.find((o: { number: number }) => o.number === order.display_id)?.id
      const held = async (id: string) => (await (await request.get(`/admin/products/${id}`, { headers: owner })).json()).product.variants[0].reserved
      expect([await held(a.id), await held(b.id)]).toEqual([2, 3])
    } finally {
      if (orderId) await cancelOrder(request, owner, orderId)
      await removeProduct(request, owner, a.id)
      await removeProduct(request, owner, b.id)
    }
  })
})

test.describe("asking to be told when an item is back", () => {
  test("only for a sold-out item; asking twice is the same as once; a bad phone or unknown item is refused", async ({ request }) => {
    const soldOut = await createProduct(request, owner, { stock: 0 })
    const inStock = await createProduct(request, owner, { stock: 5 })
    try {
      const headers = shopper()
      const ask = (variant: string, phone: string) => request.post("/store/kc/stock-alerts", { headers, data: { variant_id: variant, phone } })
      const variant = (await storeVariantId(request, soldOut.handle))!
      const first = await ask(variant, SHOP.goodPhone)
      expect(first.status()).toBe(200)
      const second = await ask(variant, SHOP.goodPhone)
      expect(await second.json(), "the answer does not say whether it was new").toEqual(await first.json())
      const stocked = await ask((await storeVariantId(request, inStock.handle))!, SHOP.goodPhone)
      expect(stocked.status()).toBe(400)
      expect((await stocked.json()).message).toMatch(/in stock/i)
      expect((await ask(variant, SHOP.badPhone)).status()).toBe(400)
      expect((await ask(`variant_${"0".repeat(32)}`, SHOP.goodPhone)).status()).toBe(404)
    } finally {
      await removeProduct(request, owner, soldOut.id)
      await removeProduct(request, owner, inStock.id)
    }
  })

  test("10 asks per address in 10 minutes, then 'wait'", async ({ request }) => {
    const product = await createProduct(request, owner, { stock: 0 })
    try {
      const headers = shopper()
      const variant = (await storeVariantId(request, product.handle))!
      const codes: number[] = []
      for (let i = 0; i < 12; i++) codes.push((await request.post("/store/kc/stock-alerts", { headers, data: { variant_id: variant, phone: SHOP.goodPhone } })).status())
      expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true)
      expect(codes.slice(10)).toEqual([429, 429])
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })
})

test.describe("reviews", () => {
  test("a review waits for the owner, is not shown until published, and is one per phone and product", async ({ request }) => {
    const product = await createProduct(request, owner, {})
    try {
      const headers = shopper()
      const store = (await (await request.get(`/store/products?handle=${product.handle}`, { headers })).json()).products[0].id
      const review = { product_id: store, name: "Api Tester", phone: SHOP.goodPhone, rating: 5, title: "Good", body: "Fresh and good, arrived quickly." }
      const first = await request.post("/store/reviews", { headers, data: review })
      expect(first.status()).toBe(200)
      const saved = await first.json()
      expect(saved.published, "waits for the owner").toBe(false)
      expect(JSON.stringify(saved), "the phone is never shown back").not.toContain(SHOP.goodPhone.slice(-8))
      const again = await request.post("/store/reviews", { headers, data: review })
      expect((await again.json()).review.id, "the same review sent again is the first one").toBe(saved.review.id)
      const other = await request.post("/store/reviews", { headers, data: { ...review, body: "A different opinion entirely, written later." } })
      expect(other.status()).toBe(400)
      const listed = await (await request.get(`/store/reviews?product_id=${store}`, { headers })).json()
      expect(listed.count, "nothing is shown before the owner publishes").toBe(0)
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })

  test("a review is checked: rating 1 to 5, a real name and phone, a sentence, a product on sale", async ({ request }) => {
    const product = await createProduct(request, owner, {})
    try {
      const headers = shopper()
      const store = (await (await request.get(`/store/products?handle=${product.handle}`, { headers })).json()).products[0].id
      const good = { product_id: store, name: "Api Tester", phone: SHOP.goodPhone, rating: 4, body: "Fresh and good, arrived quickly." }
      for (const [what, change] of [
        ["rating 0", { rating: 0 }],
        ["rating 6", { rating: 6 }],
        ["a name of one letter", { name: "A" }],
        ["a bad phone", { phone: SHOP.badPhone }],
        ["a body that is too short", { body: "ok" }],
        ["a body of 2001 letters", { body: "x".repeat(2_001) }],
      ] as const) {
        expect((await request.post("/store/reviews", { headers, data: { ...good, ...change } })).status(), what).toBe(400)
      }
      expect((await request.post("/store/reviews", { headers, data: { ...good, product_id: "prod_does_not_exist" } })).status()).toBe(404)
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })
})

test.describe("tracking an order", () => {
  test("the number and the phone give the steps; a wrong phone and an unknown number look the same; no phone or street comes back", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 10_000, stock: 5 })
    let orderId: string | undefined
    try {
      const headers = shopper()
      const cartId = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, headers)
      const order = (await (await request.post(`/store/carts/${cartId}/complete`, { headers })).json()).order
      orderId = (await (await request.get(`/admin/orders?q=${order.display_id}`, { headers: owner })).json()).orders.find((o: { number: number }) => o.number === order.display_id)?.id
      const track = (data: object) => request.post("/store/kc/track", { headers: shopper(), data })
      const good = await track({ order: order.display_id, phone: SHOP.goodPhone })
      expect(good.status()).toBe(200)
      expect(good.headers()["cache-control"] ?? "").toMatch(/no-store/)
      const body = await good.json()
      expect(body.order.steps).toHaveLength(4)
      const text = JSON.stringify(body)
      expect(text).not.toContain(SHOP.goodPhone.slice(-8))
      expect(text).not.toContain(SHOP.address.address_1)
      const wrongPhone = await track({ order: order.display_id, phone: "01898765432" })
      const unknown = await track({ order: 999_999_999, phone: SHOP.goodPhone })
      expect(wrongPhone.status()).toBe(404)
      expect(await wrongPhone.json(), "no way to tell which part was wrong").toEqual(await unknown.json())
      expect((await track({ order: `#${order.display_id}`, phone: `+88 ${SHOP.goodPhone.slice(0, 5)}-${SHOP.goodPhone.slice(5)}` })).status(), "the number as people type it").toBe(200)
    } finally {
      if (orderId) await cancelOrder(request, owner, orderId)
      await removeProduct(request, owner, product.id)
    }
  })
})
