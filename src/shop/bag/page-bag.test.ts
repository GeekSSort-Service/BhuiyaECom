import { beforeEach, describe, expect, it, vi } from "vitest"
import { readPageBag } from "./page-bag"

beforeEach(() => {
  vi.stubEnv("PUBLISHABLE_KEY", "pk_test")
})

const CART = "cart_" + "a".repeat(64)
const item = { id: "line_1", title: "Rice", thumbnail: null, quantity: 2, unit_price: 5, compare_at_unit_price: null, total: 10, product_id: "p", product_title: "Rice", product_handle: "rice", variant_id: "variant_1", variant_title: "1 kg", variant: { manage_inventory: false, allow_backorder: false }, created_at: "2026-12-01T10:00:00Z" }
const cart = (over = {}) => ({ cart: { id: CART, currency_code: "xyz", completed_at: null, items: [item], item_subtotal: 10, discount_total: 0, total: 10, promotions: [], ...over } })
const reply = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

/** A cookie jar that fails the test if a page render tries to write it (Next.js forbids that outside actions and routes). */
const jar = (id: string | null) => ({
  get: async () => id,
  set: async () => {
    throw new Error("a page render wrote the cookie")
  },
  clear: async () => {
    throw new Error("a page render cleared the cookie")
  },
})

describe("readPageBag (the layout's first bag)", () => {
  it("reads the shopper's cart without writing the cookie", async () => {
    const bag = await readPageBag({ session: jar(CART), call: { fetchImpl: reply(200, cart()) } })
    expect(bag).toMatchObject({ id: CART, count: 2, totalMinor: 1000 })
  })

  it("is an empty bag for a cart that is gone or already an order, leaving the cookie for the next action to tidy", async () => {
    expect(await readPageBag({ session: jar(CART), call: { fetchImpl: reply(404, { type: "not_found", message: "Cart not found" }) } })).toMatchObject({ count: 0 })
    expect(await readPageBag({ session: jar(CART), call: { fetchImpl: reply(200, cart({ completed_at: "2026-12-02T10:00:00Z" })) } })).toMatchObject({ count: 0 })
  })

  it("never breaks the page: a server that is down or a network error gives an empty bag, and is logged", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    expect(await readPageBag({ session: jar(CART), call: { fetchImpl: reply(503, { message: "down" }) } })).toMatchObject({ count: 0 })
    const boom = (async () => {
      throw new TypeError("fetch failed")
    }) as unknown as typeof fetch
    expect(await readPageBag({ session: jar(CART), call: { fetchImpl: boom } })).toMatchObject({ count: 0 })
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})
