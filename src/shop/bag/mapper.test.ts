import { describe, expect, it } from "vitest"
import { EMPTY_BAG, toBag } from "./mapper"

const item = (over: Record<string, unknown> = {}) => ({
  id: "line_1", title: "Rice", thumbnail: "https://x/r.jpg", quantity: 2, unit_price: 12.5, compare_at_unit_price: null, total: 25, discount_total: 0,
  product_id: "prod_1", product_title: "Basmati rice", product_handle: "basmati", variant_id: "variant_1", variant_title: "1 kg",
  variant: { id: "variant_1", title: "1 kg", manage_inventory: true, allow_backorder: false, inventory_quantity: 7 }, created_at: "2026-12-01T10:00:00Z",
  ...over,
})
const cart = (over: Record<string, unknown> = {}) => ({
  id: "cart_" + "a".repeat(64), currency_code: "xyz", completed_at: null, items: [item()], item_subtotal: 25, discount_total: 0, shipping_total: 0, total: 25, promotions: [],
  ...over,
})

describe("toBag", () => {
  it("is empty for no cart items, with a zero count", () => {
    expect(toBag(cart({ items: [], item_subtotal: 0, total: 0 }))).toMatchObject({ lines: [], count: 0, itemsMinor: 0 })
    expect(EMPTY_BAG).toMatchObject({ id: null, lines: [], count: 0 })
  })

  it("keeps the cart id and the currency, and converts the money to minor units once", () => {
    const bag = toBag(cart({ item_subtotal: 25.1, discount_total: 2.51, total: 22.59 }))
    expect(bag).toMatchObject({ id: "cart_" + "a".repeat(64), currencyCode: "xyz", itemsMinor: 2510, discountMinor: 251, totalMinor: 2259 })
  })

  it("maps a line to what the bag shows", () => {
    expect(toBag(cart()).lines[0]).toEqual({
      lineId: "line_1", variantId: "variant_1", productId: "prod_1", handle: "basmati", title: "Basmati rice", variantTitle: "1 kg",
      imageUrl: "https://x/r.jpg", unitMinor: 1250, wasUnitMinor: null, quantity: 2, lineMinor: 2500, maxQuantity: 7, bundle: null,
    })
  })

  it("knows a line that belongs to a bundle, by the marks the server puts on it", () => {
    const bundled = item({ metadata: { kc_bundle_id: "bnd_1", kc_bundle_title: "Weekend pack", kc_bundle_group: "bgrp_1" } })
    expect(toBag(cart({ items: [bundled] })).lines[0].bundle).toEqual({ id: "bnd_1", title: "Weekend pack" })
    expect(toBag(cart({ items: [item({ metadata: {} })] })).lines[0].bundle).toBeNull()
    expect(toBag(cart({ items: [item({ metadata: { kc_bundle_id: 7 } })] })).lines[0].bundle).toBeNull() // not a bundle mark: ignored, not an error
  })

  it("shows the regular price only when it is higher than the price now", () => {
    expect(toBag(cart({ items: [item({ compare_at_unit_price: 15 })] })).lines[0].wasUnitMinor).toBe(1500)
    expect(toBag(cart({ items: [item({ compare_at_unit_price: 12.5 })] })).lines[0].wasUnitMinor).toBeNull()
    expect(toBag(cart({ items: [item({ compare_at_unit_price: 10 })] })).lines[0].wasUnitMinor).toBeNull()
  })

  it("counts the pieces, not the lines", () => {
    expect(toBag(cart({ items: [item({ quantity: 2 }), item({ id: "line_2", quantity: 3 })] })).count).toBe(5)
  })

  it("lists newest lines first, as the server says lines are shown", () => {
    const bag = toBag(cart({ items: [item({ id: "old", created_at: "2026-12-01T10:00:00Z" }), item({ id: "new", created_at: "2026-12-02T10:00:00Z" })] }))
    expect(bag.lines.map((l) => l.lineId)).toEqual(["new", "old"])
  })

  it("gives the most that can be bought: the stock free, capped at 100, or 100 when stock is not counted", () => {
    const max = (variant: Record<string, unknown>) => toBag(cart({ items: [item({ variant })] })).lines[0].maxQuantity
    expect(max({ manage_inventory: true, allow_backorder: false, inventory_quantity: 3 })).toBe(3)
    expect(max({ manage_inventory: true, allow_backorder: false, inventory_quantity: 500 })).toBe(100)
    expect(max({ manage_inventory: false, allow_backorder: false })).toBe(100)
  })

  it("carries the promotion code when there is one", () => {
    expect(toBag(cart({ promotions: [{ code: "SAVE5" }] })).promoCode).toBe("SAVE5")
    expect(toBag(cart()).promoCode).toBeNull()
  })

  it("says when the cart already became an order", () => {
    expect(toBag(cart({ completed_at: "2026-12-02T10:00:00Z" })).completed).toBe(true)
    expect(toBag(cart()).completed).toBe(false)
  })
})
