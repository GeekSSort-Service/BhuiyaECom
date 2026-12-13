import { describe, expect, it } from "vitest"
import { isSoldOut, maxQuantity } from "./stock"

const variant = (over: Record<string, unknown> = {}) => ({ manage_inventory: true, allow_backorder: false, inventory_quantity: 5, ...over })

// The server counts stock as on_hand - reserved and refuses an order that would go below zero; the shop only has to show it
// truthfully (spec/01 section 5.1).
describe("isSoldOut", () => {
  it("is sold out when stock is counted, nothing is left and backorders are off", () => {
    expect(isSoldOut(variant({ inventory_quantity: 0 }))).toBe(true)
  })
  it("is not sold out while any is left", () => {
    expect(isSoldOut(variant({ inventory_quantity: 1 }))).toBe(false)
  })
  it("is never sold out when stock is not counted (a made-to-order item)", () => {
    expect(isSoldOut(variant({ manage_inventory: false, inventory_quantity: undefined }))).toBe(false)
  })
  it("is not sold out when backorders are allowed", () => {
    expect(isSoldOut(variant({ inventory_quantity: 0, allow_backorder: true }))).toBe(false)
  })
})

describe("maxQuantity", () => {
  it("is what is left, up to the server's limit of 100 a line", () => {
    expect(maxQuantity(variant({ inventory_quantity: 7 }))).toBe(7)
    expect(maxQuantity(variant({ inventory_quantity: 5000 }))).toBe(100)
  })
  it("is 100 when stock is not counted", () => {
    expect(maxQuantity(variant({ manage_inventory: false, inventory_quantity: undefined }))).toBe(100)
  })
  it("is 0 when sold out", () => {
    expect(maxQuantity(variant({ inventory_quantity: 0 }))).toBe(0)
  })
})
