import { beforeEach, describe, expect, it, vi } from "vitest"
import { createBagService } from "./service"

beforeEach(() => {
  vi.stubEnv("PUBLISHABLE_KEY", "pk_test")
})

const CART = "cart_" + "a".repeat(64)
const NEW_CART = "cart_" + "b".repeat(64)
const item = { id: "line_1", title: "Rice", thumbnail: null, quantity: 1, unit_price: 5, compare_at_unit_price: null, total: 5, discount_total: 0, product_id: "p", product_title: "Rice", product_handle: "rice", variant_id: "variant_1", variant_title: "1 kg", variant: { id: "variant_1", title: "1 kg", manage_inventory: false, allow_backorder: false }, created_at: "2026-12-01T10:00:00Z" }
const cartBody = (id = CART, over: Record<string, unknown> = {}) => ({ cart: { id, currency_code: "xyz", completed_at: null, items: [item], item_subtotal: 5, discount_total: 0, shipping_total: 0, total: 5, promotions: [], ...over } })
const region = { regions: [{ id: "reg_1", name: "Shop", currency_code: "xyz" }] }

type Reply = { status: number; body: unknown }
/** A fake API: answers by method and path, records every call. */
function api(routes: Record<string, Reply | Reply[]>) {
  const calls: string[] = []
  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname
    const key = `${init?.method ?? "GET"} ${path}`
    calls.push(`${key} ${init?.body ?? ""}`.trim())
    const entry = routes[key]
    if (!entry) return new Response(JSON.stringify({ message: `no route ${key}` }), { status: 599 })
    const reply = Array.isArray(entry) ? (entry.length > 1 ? entry.shift()! : entry[0]) : entry
    return new Response(JSON.stringify(reply.body), { status: reply.status })
  }
  return { fetchImpl: fetchImpl as typeof fetch, calls }
}
function memorySession(initial: string | null = null) {
  const s = { id: initial, cleared: 0, async get() { return s.id }, async set(id: string) { s.id = id }, async clear() { s.id = null; s.cleared++ } }
  return s
}
const ok = (body: unknown): Reply => ({ status: 200, body })
const refuse = (message: string, status = 400): Reply => ({ status, body: { type: "not_allowed", message } })

describe("bag service: read", () => {
  it("is an empty bag when there is no cart yet, without calling the API", async () => {
    const { fetchImpl, calls } = api({})
    const result = await createBagService({ session: memorySession(), call: { fetchImpl } }).read()
    expect(result).toMatchObject({ ok: true, bag: { count: 0, id: null } })
    expect(calls).toEqual([])
  })

  it("reads the cart the cookie names", async () => {
    const { fetchImpl } = api({ [`GET /store/carts/${CART}`]: ok(cartBody()) })
    const result = await createBagService({ session: memorySession(CART), call: { fetchImpl } }).read()
    expect(result).toMatchObject({ ok: true, bag: { count: 1, totalMinor: 500 } })
  })

  it("forgets a cart that is gone and shows an empty bag", async () => {
    const session = memorySession(CART)
    const { fetchImpl } = api({ [`GET /store/carts/${CART}`]: refuse("Cart not found", 404) })
    expect(await createBagService({ session, call: { fetchImpl } }).read()).toMatchObject({ ok: true, bag: { count: 0 } })
    expect(session.cleared).toBe(1)
  })

  it("forgets a cart that already became an order", async () => {
    const session = memorySession(CART)
    const { fetchImpl } = api({ [`GET /store/carts/${CART}`]: ok(cartBody(CART, { completed_at: "2026-12-02T10:00:00Z" })) })
    expect(await createBagService({ session, call: { fetchImpl } }).read()).toMatchObject({ ok: true, bag: { count: 0 } })
    expect(session.cleared).toBe(1)
  })

  it("never forgets the cart because the server is down: the bag must not be replaced by a hiccup", async () => {
    const session = memorySession(CART)
    const { fetchImpl } = api({ [`GET /store/carts/${CART}`]: { status: 503, body: {} } })
    expect(await createBagService({ session, call: { fetchImpl } }).read()).toMatchObject({ ok: false, error: "unavailable" })
    expect(session.cleared).toBe(0)
    expect(session.id).toBe(CART)
  })
})

describe("bag service: add a bundle", () => {
  const BUNDLE = "bnd_" + "c".repeat(8)

  it("adds the bundle to the bag the cookie names, then reads the bag back", async () => {
    const { fetchImpl, calls } = api({ [`POST /store/bundles/${BUNDLE}/add`]: ok({ ok: true, group: "bgrp_1", bundle_total: 66 }), [`GET /store/carts/${CART}`]: ok(cartBody()) })
    const result = await createBagService({ session: memorySession(CART), call: { fetchImpl } }).addBundle(BUNDLE)
    expect(result).toMatchObject({ ok: true, bag: { id: CART, count: 1 } })
    expect(calls[0]).toBe(`POST /store/bundles/${BUNDLE}/add {"cart_id":"${CART}"}`)
  })

  it("starts an empty bag first when there is none (the server adds a bundle only to a bag that exists), and remembers it", async () => {
    const session = memorySession()
    const { fetchImpl, calls } = api({ "GET /store/regions": ok(region), "POST /store/carts": ok(cartBody(NEW_CART, { items: [] })), [`POST /store/bundles/${BUNDLE}/add`]: ok({ ok: true }), [`GET /store/carts/${NEW_CART}`]: ok(cartBody(NEW_CART)) })
    const result = await createBagService({ session, call: { fetchImpl } }).addBundle(BUNDLE)
    expect(result).toMatchObject({ ok: true, bag: { id: NEW_CART } })
    expect(session.id).toBe(NEW_CART)
    expect(calls.find((c) => c.startsWith("POST /store/carts "))).toBe('POST /store/carts {"region_id":"reg_1"}')
    expect(calls.find((c) => c.includes("/add"))).toContain(`"cart_id":"${NEW_CART}"`)
  })

  it("starts a new bag once when the one it remembered is gone, and adds the bundle to that", async () => {
    const session = memorySession(CART)
    const { fetchImpl } = api({
      [`POST /store/bundles/${BUNDLE}/add`]: [refuse("Cart not found", 404), ok({ ok: true })],
      "GET /store/regions": ok(region),
      "POST /store/carts": ok(cartBody(NEW_CART, { items: [] })),
      [`GET /store/carts/${NEW_CART}`]: ok(cartBody(NEW_CART)),
    })
    expect(await createBagService({ session, call: { fetchImpl } }).addBundle(BUNDLE)).toMatchObject({ ok: true, bag: { id: NEW_CART } })
    expect(session.id).toBe(NEW_CART)
  })

  it("says why when the server refuses (a part ran out), shows the bag as it is, and never repeats the write", async () => {
    const { fetchImpl, calls } = api({ [`POST /store/bundles/${BUNDLE}/add`]: refuse("Sorry, an item in this bundle is out of stock"), [`GET /store/carts/${CART}`]: ok(cartBody()) })
    const result = await createBagService({ session: memorySession(CART), call: { fetchImpl } }).addBundle(BUNDLE)
    expect(result).toMatchObject({ ok: false, message: "Sorry, an item in this bundle is out of stock", bag: { count: 1 } })
    expect(calls.filter((c) => c.startsWith("POST /store/bundles"))).toHaveLength(1)
  })
})

describe("bag service: add", () => {
  it("makes a cart with the item in the shop's region when there is none, and remembers it", async () => {
    const session = memorySession()
    const { fetchImpl, calls } = api({ "GET /store/regions": ok(region), "POST /store/carts": ok(cartBody(NEW_CART)) })
    const result = await createBagService({ session, call: { fetchImpl } }).add("variant_1", 2)
    expect(result).toMatchObject({ ok: true, bag: { id: NEW_CART } })
    expect(session.id).toBe(NEW_CART)
    expect(calls.find((c) => c.startsWith("POST /store/carts "))).toContain('"region_id":"reg_1"')
    expect(calls.find((c) => c.startsWith("POST /store/carts "))).toContain('"quantity":2')
  })

  it("adds a line to the cart it has", async () => {
    const { fetchImpl, calls } = api({ [`POST /store/carts/${CART}/line-items`]: ok(cartBody()) })
    await createBagService({ session: memorySession(CART), call: { fetchImpl } }).add("variant_1", 1)
    expect(calls).toEqual([`POST /store/carts/${CART}/line-items {"variant_id":"variant_1","quantity":1}`])
  })

  it("starts a new cart with the item when the old one is gone (once), and tells nothing to the shopper", async () => {
    const session = memorySession(CART)
    const { fetchImpl } = api({
      [`POST /store/carts/${CART}/line-items`]: refuse("Cart not found", 404),
      "GET /store/regions": ok(region),
      "POST /store/carts": ok(cartBody(NEW_CART)),
    })
    const result = await createBagService({ session, call: { fetchImpl } }).add("variant_1", 1)
    expect(result).toMatchObject({ ok: true, bag: { id: NEW_CART } })
    expect(session.id).toBe(NEW_CART)
  })

  it("says out of stock and keeps the bag as it was", async () => {
    const { fetchImpl } = api({
      [`POST /store/carts/${CART}/line-items`]: refuse("Some variant does not have the required inventory"),
      [`GET /store/carts/${CART}`]: ok(cartBody()),
    })
    const result = await createBagService({ session: memorySession(CART), call: { fetchImpl } }).add("variant_1", 9)
    expect(result).toMatchObject({ ok: false, error: "out_of_stock", bag: { count: 1 } })
  })

  it("does not repeat a write when the server is unavailable (an item must not be added twice)", async () => {
    const { fetchImpl, calls } = api({ [`POST /store/carts/${CART}/line-items`]: { status: 503, body: {} }, [`GET /store/carts/${CART}`]: ok(cartBody()) })
    const result = await createBagService({ session: memorySession(CART), call: { fetchImpl } }).add("variant_1", 1)
    expect(result).toMatchObject({ ok: false, error: "unavailable" })
    expect(calls.filter((c) => c.startsWith("POST") && c.includes("line-items"))).toHaveLength(1)
  })
})

describe("bag service: change and remove", () => {
  it("sets a quantity", async () => {
    const { fetchImpl, calls } = api({ [`POST /store/carts/${CART}/line-items/line_1`]: ok(cartBody()) })
    expect(await createBagService({ session: memorySession(CART), call: { fetchImpl } }).setQuantity("line_1", 3)).toMatchObject({ ok: true })
    expect(calls).toEqual([`POST /store/carts/${CART}/line-items/line_1 {"quantity":3}`])
  })

  it("removes a line and gives the bag the server returns", async () => {
    const { fetchImpl } = api({ [`DELETE /store/carts/${CART}/line-items/line_1`]: ok({ id: "line_1", object: "line-item", deleted: true, parent: cartBody().cart }) })
    expect(await createBagService({ session: memorySession(CART), call: { fetchImpl } }).remove("line_1")).toMatchObject({ ok: true, bag: { count: 1 } })
  })

  it("answers 'cart gone' with an empty bag when there is no cart to change", async () => {
    const { fetchImpl, calls } = api({})
    expect(await createBagService({ session: memorySession(), call: { fetchImpl } }).setQuantity("line_1", 2)).toMatchObject({ ok: true, bag: { count: 0 } })
    expect(calls).toEqual([])
  })
})

describe("bag service: promo code", () => {
  it("puts a code on the bag and gives the bag the server priced with it", async () => {
    const { fetchImpl, calls } = api({ [`POST /store/carts/${CART}`]: ok(cartBody(CART, { discount_total: 1, total: 4, promotions: [{ code: "WELCOME" }] })) })
    const result = await createBagService({ session: memorySession(CART), call: { fetchImpl } }).applyPromo("WELCOME")
    expect(calls).toEqual([`POST /store/carts/${CART} {"promo_codes":["WELCOME"]}`])
    expect(result).toMatchObject({ ok: true, bag: { promoCode: "WELCOME", discountMinor: 100, totalMinor: 400 } })
  })

  it("shows the server's refusal of a code in its own words and leaves the bag as it was", async () => {
    const { fetchImpl } = api({ [`POST /store/carts/${CART}`]: refuse("The promotion code NOPE is invalid"), [`GET /store/carts/${CART}`]: ok(cartBody()) })
    const result = await createBagService({ session: memorySession(CART), call: { fetchImpl } }).applyPromo("NOPE")
    expect(result).toMatchObject({ ok: false, error: "invalid", message: "The promotion code NOPE is invalid", bag: { count: 1, promoCode: null } })
  })

  it("takes the code off", async () => {
    const { fetchImpl, calls } = api({ [`POST /store/carts/${CART}`]: ok(cartBody()) })
    expect(await createBagService({ session: memorySession(CART), call: { fetchImpl } }).removePromo()).toMatchObject({ ok: true, bag: { promoCode: null } })
    expect(calls).toEqual([`POST /store/carts/${CART} {"promo_codes":[]}`])
  })

  it("has nothing to put a code on when there is no bag", async () => {
    const { fetchImpl, calls } = api({})
    expect(await createBagService({ session: memorySession(), call: { fetchImpl } }).applyPromo("WELCOME")).toMatchObject({ ok: true, bag: { count: 0 } })
    expect(calls).toEqual([])
  })
})
