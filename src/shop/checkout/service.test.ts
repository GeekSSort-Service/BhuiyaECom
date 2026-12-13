import { beforeEach, describe, expect, it } from "vitest"
import { createCheckoutService, type OrderAccess } from "./service"
import type { CheckoutValues } from "./types"

beforeEach(() => {
  process.env.PUBLISHABLE_KEY = "pk_test"
})

const CART = "cart_" + "a".repeat(64)
const ORDER = "order_" + "b".repeat(32)
const item = { id: "line_1", title: "Rice", product_title: "Rice 5kg", variant_title: "5 kg", thumbnail: null, quantity: 2, unit_price: 12.5, total: 25, product_id: "p", product_handle: "rice", variant_id: "variant_1" }
const cartBody = (over: Record<string, unknown> = {}) => ({ cart: { id: CART, currency_code: "pgk", completed_at: null, items: [item], item_subtotal: 25, discount_total: 0, shipping_total: 0, total: 25, promotions: [], shipping_methods: [], ...over } })
const orderBody = { type: "order", order: { id: ORDER, display_id: 7, created_at: "2026-12-09T03:30:00Z", status: "pending", currency_code: "pgk", item_subtotal: 25, discount_total: 0, shipping_total: 7.5, tax_total: 0, total: 32.5, metadata: { kc_confirmation: "pending" }, shipping_address: { first_name: "Mere Kila", phone: "+67570000000", address_1: "Lot 5" }, shipping_methods: [{ name: "Port Moresby", amount: 7.5 }], items: [item] } }

type Reply = { status: number; body: unknown }
function api(routes: Record<string, Reply>) {
  const calls: string[] = []
  const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname + new URL(String(url)).search
    const key = `${init?.method ?? "GET"} ${path}`
    calls.push(`${key} ${init?.body ?? ""}`.trim())
    const reply = routes[key]
    if (!reply) return new Response(JSON.stringify({ message: `no route ${key}` }), { status: 599 })
    return new Response(JSON.stringify(reply.body), { status: reply.status })
  }
  return { fetchImpl: fetchImpl as typeof fetch, calls }
}
const memorySession = (initial: string | null = CART) => {
  const s = { id: initial, cleared: 0, async get() { return s.id }, async set(id: string) { s.id = id }, async clear() { s.id = null; s.cleared++ } }
  return s
}
const memoryAccess = () => {
  const a = { saved: null as null | [string, string], async remember(order: string, cart: string) { a.saved = [order, cart] }, async cartFor(order: string) { return a.saved?.[0] === order ? a.saved[1] : null } }
  return a satisfies OrderAccess
}
const ok = (body: unknown): Reply => ({ status: 200, body })

const values: CheckoutValues = {
  fullName: "Mere Kila", phone: "7000 0000", smsOk: false, address1: "Lot 5", area: "", city: "Port Moresby", province: "National Capital District",
  note: "", countryCode: "pg", deliveryOptionId: "so_inside_dhaka", paymentMethodId: "cod",
}
const optionsBody = { shipping_options: [{ id: "so_inside_dhaka", name: "Port Moresby", amount: 7.5 }, { id: "so_outside_dhaka", name: "Rest of PNG", amount: 15 }], count: 2, offset: 0, limit: 2 }

describe("checkout service: load", () => {
  it("is null when there is no bag or it is empty, so the page can send the shopper back", async () => {
    expect(await createCheckoutService({ session: memorySession(null), access: memoryAccess(), call: {} }).load()).toBeNull()
    const { fetchImpl } = api({ [`GET /store/carts/${CART}`]: ok(cartBody({ items: [] })) })
    expect(await createCheckoutService({ session: memorySession(), access: memoryAccess(), call: { fetchImpl } }).load()).toBeNull()
  })

  it("gives the summary and the delivery options priced for this cart", async () => {
    const { fetchImpl } = api({ [`GET /store/carts/${CART}`]: ok(cartBody()), [`GET /store/shipping-options?cart_id=${CART}`]: ok(optionsBody) })
    const loaded = await createCheckoutService({ session: memorySession(), access: memoryAccess(), call: { fetchImpl } }).load()
    expect(loaded?.summary.totals).toMatchObject({ itemsMinor: 2500, count: 2, deliveryMinor: null })
    expect(loaded?.options).toEqual([{ id: "so_inside_dhaka", label: "Port Moresby", priceMinor: 750 }, { id: "so_outside_dhaka", label: "Rest of PNG", priceMinor: 1500 }])
  })
})

describe("checkout service: place", () => {
  const routes = () => ({
    [`POST /store/carts/${CART}`]: ok(cartBody()),
    [`POST /store/carts/${CART}/shipping-methods`]: ok(cartBody()),
    [`POST /store/carts/${CART}/complete`]: ok(orderBody),
  })

  it("saves the address, picks the zone from the province, places the order, forgets the bag and remembers who may see the order", async () => {
    const { fetchImpl, calls } = api(routes())
    const session = memorySession()
    const access = memoryAccess()
    const result = await createCheckoutService({ session, access, call: { fetchImpl } }).place(values)
    expect(result).toEqual({ ok: true, orderId: ORDER })
    expect(calls.map((c) => c.split(" ").slice(0, 2).join(" "))).toEqual([`POST /store/carts/${CART}`, `POST /store/carts/${CART}/shipping-methods`, `POST /store/carts/${CART}/complete`])
    expect(calls[1]).toContain('"option_id":"so_inside_dhaka"')
    expect(calls[0]).toContain('"city":"National Capital District"')
    expect(session.cleared).toBe(1)
    expect(access.saved).toEqual([ORDER, CART])
  })

  it("ignores a delivery option that does not match the province (the province decides the zone)", async () => {
    const { fetchImpl, calls } = api(routes())
    await createCheckoutService({ session: memorySession(), access: memoryAccess(), call: { fetchImpl } }).place({ ...values, province: "Morobe", city: "Lae", deliveryOptionId: "so_inside_dhaka" })
    expect(calls[1]).toContain('"option_id":"so_outside_dhaka"')
  })

  it("does not place the order when the total changed since the shopper looked: says so, with the new total, and asks for a fresh look", async () => {
    const priced = cartBody({ shipping_methods: [{ name: "Port Moresby", amount: 7.5 }], shipping_total: 7.5, total: 32.5 })
    const { fetchImpl, calls } = api({ ...routes(), [`POST /store/carts/${CART}/shipping-methods`]: ok(priced) })
    const session = memorySession()
    const result = await createCheckoutService({ session, access: memoryAccess(), call: { fetchImpl } }).place(values, 3000)
    expect(result).toMatchObject({ ok: false, refresh: true, message: expect.stringMatching(/total is now \D*32\.50.*changed/i) })
    expect(calls.filter((c) => c.includes("/complete"))).toHaveLength(0)
    expect(session.cleared).toBe(0)
  })

  it("places the order when the total is the one the shopper saw", async () => {
    const priced = cartBody({ shipping_methods: [{ name: "Port Moresby", amount: 7.5 }], shipping_total: 7.5, total: 32.5 })
    const { fetchImpl } = api({ ...routes(), [`POST /store/carts/${CART}/shipping-methods`]: ok(priced) })
    const result = await createCheckoutService({ session: memorySession(), access: memoryAccess(), call: { fetchImpl } }).place(values, 3250)
    expect(result).toEqual({ ok: true, orderId: ORDER })
  })

  it("refuses wrong fields without calling the API, keeping the words per field", async () => {
    const { fetchImpl, calls } = api(routes())
    const result = await createCheckoutService({ session: memorySession(), access: memoryAccess(), call: { fetchImpl } }).place({ ...values, phone: "123", fullName: "" })
    expect(result).toMatchObject({ ok: false, fieldErrors: { fullName: expect.any(String), phone: expect.any(String) } })
    expect(calls).toEqual([])
  })

  it("says the bag is empty when there is no cart", async () => {
    const result = await createCheckoutService({ session: memorySession(null), access: memoryAccess(), call: {} }).place(values)
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/bag is empty/i) })
  })

  it("shows the server's refusal as it is and keeps the bag (stock ran out, a code ended)", async () => {
    const { fetchImpl } = api({ ...routes(), [`POST /store/carts/${CART}/complete`]: { status: 400, body: { type: "not_allowed", message: "Some variant does not have the required inventory" } } })
    const session = memorySession()
    const result = await createCheckoutService({ session, access: memoryAccess(), call: { fetchImpl } }).place(values)
    expect(result).toEqual({ ok: false, message: "Some variant does not have the required inventory" })
    expect(session.cleared).toBe(0)
  })

  it("says it could not reach the shop, in plain words, when the server is down (and never repeats the order)", async () => {
    const { fetchImpl, calls } = api({ ...routes(), [`POST /store/carts/${CART}/complete`]: { status: 503, body: null } })
    const result = await createCheckoutService({ session: memorySession(), access: memoryAccess(), call: { fetchImpl } }).place(values)
    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(/try again/i) })
    expect(calls.filter((c) => c.includes("/complete"))).toHaveLength(1)
  })
})

describe("checkout service: order", () => {
  it("reads the order with the cart id that was remembered for it, and only for that order", async () => {
    const access = memoryAccess()
    await access.remember(ORDER, CART)
    const { fetchImpl } = api({ [`GET /store/orders/${ORDER}`]: ok({ order: orderBody.order }) })
    const view = await createCheckoutService({ session: memorySession(null), access, call: { fetchImpl } }).order(ORDER)
    expect(view).toMatchObject({ number: "7", status: "placed" })
    expect(await createCheckoutService({ session: memorySession(null), access, call: { fetchImpl } }).order("order_" + "c".repeat(32))).toBeNull()
  })
})
