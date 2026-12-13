import { describe, expect, it } from "vitest"
import { toDetail } from "./detail"
import type { StoreProduct, StoreVariant } from "./types"

const variant = (id: string, over: Partial<StoreVariant> = {}, amount = 12.5, original = amount): StoreVariant => ({
  id, title: id, manage_inventory: false, allow_backorder: false,
  calculated_price: { calculated_amount: amount, original_amount: original, currency_code: "xyz", calculated_price: { price_list_type: null } },
  ...over,
})
const product = (over: Partial<StoreProduct> = {}): StoreProduct => ({
  id: "prod_1", handle: "rice", title: "Rice", thumbnail: null, images: [], variants: [variant("v1")], ...over,
})

describe("toDetail", () => {
  it("carries the words and the category trail, with safe defaults for what the API leaves out", () => {
    const d = toDetail(product({ subtitle: "5 kg", description: "Long grain.", categories: [{ id: "c", name: "Rice", handle: "rice" }] }))
    expect(d).toMatchObject({ title: "Rice", subtitle: "5 kg", description: "Long grain.", categories: [{ id: "c", name: "Rice", handle: "rice" }] })
    expect(toDetail(product())).toMatchObject({ subtitle: null, description: null, categories: [] })
  })

  it("lists all pictures, the thumbnail first and not twice", () => {
    const d = toDetail(product({ thumbnail: "https://x/t.jpg", images: [{ id: "i1", url: "https://x/a.jpg" }, { id: "i2", url: "https://x/t.jpg" }] }))
    expect(d.images.map((i) => i.url)).toEqual(["https://x/t.jpg", "https://x/a.jpg"])
  })

  it("converts each variant's price to minor units once, with the old price only when it is higher", () => {
    const d = toDetail(product({ variants: [variant("v1", {}, 12.5, 15), variant("v2", {}, 9.99)] }))
    expect(d.variants[0]).toMatchObject({ id: "v1", priceMinor: 1250, wasMinor: 1500 })
    expect(d.variants[1]).toMatchObject({ priceMinor: 999, wasMinor: null })
    expect(d.currencyCode).toBe("xyz")
  })

  it("marks sold-out variants and gives the most that can be bought of each", () => {
    const d = toDetail(product({ variants: [variant("v1", { manage_inventory: true, inventory_quantity: 0 }), variant("v2", { manage_inventory: true, inventory_quantity: 3 }), variant("v3")] }))
    expect(d.variants.map((v) => [v.soldOut, v.maxQuantity])).toEqual([[true, 0], [false, 3], [false, 100]])
    expect(d.soldOut).toBe(false)
    expect(toDetail(product({ variants: [variant("v1", { manage_inventory: true, inventory_quantity: 0 })] })).soldOut).toBe(true)
  })

  it("names the variants only when the shopper has a choice", () => {
    expect(toDetail(product()).hasChoice).toBe(false)
    expect(toDetail(product({ variants: [variant("a"), variant("b")] })).hasChoice).toBe(true)
  })
})
