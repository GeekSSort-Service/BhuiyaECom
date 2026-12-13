// A shopper fills a bag and places a cash order. These are the rules that must never break: the price comes from the server,
// stock is never oversold, and pressing "order" twice makes one order.
import { expect, test } from "@playwright/test"
import { SHOP } from "./fixtures"
import { cancelOrder, createProduct, readyCart, removeProduct, shopper, staffHeaders, storeVariantId } from "./helpers"

// read per test: the token file is written by setup.ts, after this file is loaded
let owner: Record<string, string>
let shop: Record<string, string> // this test's shopper: the key plus an address of their own
test.beforeEach(() => {
  shop = shopper()
  const staff = staffHeaders()
  test.skip(!staff, "no staff login configured")
  owner = staff as Record<string, string>
})

async function onHand(request: Parameters<typeof cancelOrder>[0], productId: string) {
  const { product } = await (await request.get(`/admin/products/${productId}`, { headers: owner })).json()
  return { onHand: product.variants[0].on_hand as number, reserved: product.variants[0].reserved as number }
}

test.describe("the bag", () => {
  test("totals are worked out by the server: quantity times price, and a changed quantity changes the total", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 25_000, stock: 20 })
    try {
      const variant = (await storeVariantId(request, product.handle))!
      const made = await request.post("/store/carts", { headers: shop, data: { region_id: SHOP.regionId, items: [{ variant_id: variant, quantity: 3 }] } })
      expect(made.status()).toBe(200)
      const cart = (await made.json()).cart
      expect(cart.items).toHaveLength(1)
      expect(cart.items[0]).toMatchObject({ quantity: 3, unit_price: 250, total: 750 })

      const line = cart.items[0].id
      const changed = await request.post(`/store/carts/${cart.id}/line-items/${line}`, { headers: shop, data: { quantity: 5 } })
      expect(changed.status()).toBe(200)
      expect((await changed.json()).cart.items[0]).toMatchObject({ quantity: 5, total: 1250 })
      const removed = await request.delete(`/store/carts/${cart.id}/line-items/${line}`, { headers: shop })
      expect(removed.status()).toBe(200)
      expect((await (await request.get(`/store/carts/${cart.id}`, { headers: shop })).json()).cart.items).toHaveLength(0)
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })

  test("a shopper cannot name their own price or quantity limits", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 25_000, stock: 20 })
    try {
      const variant = (await storeVariantId(request, product.handle))!
      const cheat = await request.post("/store/carts", {
        headers: shop,
        data: { region_id: SHOP.regionId, items: [{ variant_id: variant, quantity: 1, unit_price: 1, price: 1, total: 0 }] },
      })
      if (cheat.status() === 200) expect((await cheat.json()).cart.items[0].unit_price, "an invented price must be ignored").toBe(250)
      else expect(cheat.status()).toBe(400)
      for (const quantity of [0, -1, 1.5, "2", 101]) {
        const answer = await request.post("/store/carts", { headers: shop, data: { region_id: SHOP.regionId, items: [{ variant_id: variant, quantity }] } })
        expect(answer.status(), `quantity ${JSON.stringify(quantity)}`).toBe(400)
      }
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })

  test("an unknown cart or variant is a clear 404/400, never a 500", async ({ request }) => {
    expect((await request.get("/store/carts/cart_does_not_exist", { headers: shop })).status()).toBe(404)
    const made = await request.post("/store/carts", { headers: shop, data: { region_id: SHOP.regionId, items: [{ variant_id: "variant_nope", quantity: 1 }] } })
    expect([400, 404]).toContain(made.status())
    const region = await request.post("/store/carts", { headers: shop, data: { region_id: "reg_nowhere" } })
    expect([400, 404], "the contract allows either").toContain(region.status())
    expect((await region.json()).message).toMatch(/region/i)
  })
})

test.describe("placing the order", () => {
  test("a good order: totals add up, the admin sees it, stock is held, and cancelling frees it", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 10_000, stock: 5 })
    let orderId: string | undefined
    try {
      const variant = (await storeVariantId(request, product.handle))!
      const fee = (await (await request.get("/admin/delivery", { headers: owner })).json()).inside_fee_paisa as number // the shop's own setting, whatever the owner has set
      const cart = await readyCart(request, variant, 2, shop)
      const placed = await request.post(`/store/carts/${cart}/complete`, { headers: shop })
      expect(placed.status(), await placed.text()).toBe(200)
      const { type, order } = await placed.json()
      expect(type).toBe("order")
      expect(order.total, "items 2 x 100 plus delivery").toBe(200 + fee / 100)

      const found = await (await request.get("/admin/orders?limit=20", { headers: owner })).json()
      const mine = found.orders.find((o: { number: number }) => o.number === order.display_id)
      expect(mine, "the order is on the admin's order list").toBeTruthy()
      orderId = mine.id
      expect(mine).toMatchObject({ status: "pending", subtotal_paisa: 20_000, delivery_paisa: fee, total_paisa: 20_000 + fee })
      expect(mine.items).toHaveLength(1)

      expect(await onHand(request, product.id), "two units are held for the order").toEqual({ onHand: 5, reserved: 2 })
      await cancelOrder(request, owner, orderId!)
      expect(await onHand(request, product.id), "a cancelled order gives its stock back").toEqual({ onHand: 5, reserved: 0 })
    } finally {
      if (orderId) await cancelOrder(request, owner, orderId)
      await removeProduct(request, owner, product.id)
    }
  })

  test("pressing order twice makes one order (also two at the same moment)", async ({ request }) => {
    const product = await createProduct(request, owner, { stock: 5 })
    let orderId: string | undefined
    try {
      const cart = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, shop)
      const answers = await Promise.all([1, 2, 3, 4].map(() => request.post(`/store/carts/${cart}/complete`, { headers: shop })))
      const orders = await Promise.all(answers.map(async (a) => ({ status: a.status(), body: await a.json() })))
      expect(orders.map((o) => o.status), JSON.stringify(orders.map((o) => o.body).slice(0, 1))).toEqual([200, 200, 200, 200])
      expect(new Set(orders.map((o) => o.body.order.id)).size, "all four answers are the same order").toBe(1)
      expect((await onHand(request, product.id)).reserved, "stock was held once").toBe(1)
      const again = await request.post(`/store/carts/${cart}/complete`, { headers: shop })
      expect((await again.json()).order.id).toBe(orders[0].body.order.id)
      const list = await (await request.get("/admin/orders?limit=20", { headers: owner })).json()
      orderId = list.orders.find((o: { number: number }) => o.number === orders[0].body.order.display_id)?.id
    } finally {
      if (orderId) await cancelOrder(request, owner, orderId)
      await removeProduct(request, owner, product.id)
    }
  })

  test("never sells more than is in stock, even when many shoppers order at once", async ({ request }) => {
    const product = await createProduct(request, owner, { stock: 3 })
    const placedNumbers: number[] = []
    try {
      const variant = (await storeVariantId(request, product.handle))!
      const shoppers = Array.from({ length: 8 }, () => shopper())
      const carts = await Promise.all(shoppers.map((who) => readyCart(request, variant, 1, who)))
      const answers = await Promise.all(carts.map((cart, i) => request.post(`/store/carts/${cart}/complete`, { headers: shoppers[i] })))
      // note every order at once, so the cleanup below finds them even when an expectation fails
      for (const a of answers) if (a.status() === 200) placedNumbers.push((await a.json()).order.display_id)
      expect(placedNumbers.length, `statuses ${answers.map((a) => a.status()).join(",")}`).toBe(3)
      for (const refused of answers.filter((a) => a.status() !== 200)) {
        expect(refused.status()).toBe(400)
        expect((await refused.json()).type).toBe("not_allowed")
      }
      expect(await onHand(request, product.id)).toEqual({ onHand: 3, reserved: 3 })
    } finally {
      const list = await (await request.get("/admin/orders?limit=100", { headers: owner })).json()
      for (const o of list.orders) if (placedNumbers.includes(o.number)) await cancelOrder(request, owner, o.id)
      await removeProduct(request, owner, product.id)
    }
  })

  test("refuses an order that is not ready, and nothing is created or held", async ({ request }) => {
    const product = await createProduct(request, owner, { stock: 5 })
    try {
      const variant = (await storeVariantId(request, product.handle))!
      const bare = (await (await request.post("/store/carts", { headers: shop, data: { region_id: SHOP.regionId, items: [{ variant_id: variant, quantity: 1 }] } })).json()).cart.id
      const noAddress = await request.post(`/store/carts/${bare}/complete`, { headers: shop })
      expect(noAddress.status()).toBe(400)

      const emptyId = (await (await request.post("/store/carts", { headers: shop, data: { region_id: SHOP.regionId } })).json()).cart.id
      const empty = await request.post(`/store/carts/${emptyId}/complete`, { headers: shop })
      expect(empty.status()).toBe(400)
      expect((await empty.json()).message).toMatch(/empty/i)

      for (const [what, address] of [
        ["a phone that is not a mobile number", { ...SHOP.address, phone: SHOP.badPhone }],
        ["no name", { ...SHOP.address, first_name: "" }],
        ["no street address", { ...SHOP.address, address_1: "" }],
      ] as const) {
        const id = (await (await request.post("/store/carts", { headers: shop, data: { region_id: SHOP.regionId, items: [{ variant_id: variant, quantity: 1 }] } })).json()).cart.id
        await request.post(`/store/carts/${id}`, { headers: shop, data: { shipping_address: address } })
        await request.post(`/store/carts/${id}/shipping-methods`, { headers: shop, data: { option_id: SHOP.shippingOptionId } })
        const answer = await request.post(`/store/carts/${id}/complete`, { headers: shop })
        expect(answer.status(), what).toBe(400)
        expect((await answer.json()).type, what).toBe("invalid_data")
      }
      expect((await onHand(request, product.id)).reserved, "no refused order holds stock").toBe(0)
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })

  test("a product hidden after it was put in a bag cannot be ordered", async ({ request }) => {
    const product = await createProduct(request, owner, { stock: 5 })
    try {
      const cart = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, shop)
      await request.post(`/admin/products/${product.id}`, { headers: owner, data: { status: "draft" } })
      const answer = await request.post(`/store/carts/${cart}/complete`, { headers: shop })
      expect(answer.status()).toBe(400)
      expect((await answer.json()).message).toMatch(/no longer available/i)
    } finally {
      await removeProduct(request, owner, product.id)
    }
  })

  test("a customer cannot read another customer's order by guessing", async ({ request }) => {
    for (const id of ["order_1", "1", "01a259d7-47ee-7186-9ae5-ba6e8c11da19", "../admin/orders"]) {
      const answer = await request.get(`/store/orders/${encodeURIComponent(id)}`, { headers: shop })
      expect(answer.status(), id).toBe(404)
    }
  })
})
