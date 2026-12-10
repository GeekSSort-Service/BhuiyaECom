import { describe, expect, it } from "vitest"
import { toCard } from "./card"
import type { StoreProduct, StoreVariant } from "./types"

const variant = (id: string, amount: number, over: Partial<StoreVariant> = {}, original = amount): StoreVariant => ({
  id,
  title: id,
  manage_inventory: true,
  allow_backorder: false,
  inventory_quantity: 5,
  calculated_price: { calculated_amount: amount, original_amount: original, currency_code: "xyz", calculated_price: { price_list_type: null } },
  ...over,
})
const product = (over: Partial<StoreProduct> = {}): StoreProduct => ({
  id: "prod_1",
  handle: "rice-1kg",
  title: "Rice 1kg",
  thumbnail: null,
  images: [],
  variants: [variant("variant_a", 12.5)],
  ...over,
})

describe("toCard", () => {
  it("turns the API's decimal price into integer minor units, with the region's currency", () => {
    expect(toCard(product())).toMatchObject({ id: "prod_1", handle: "rice-1kg", title: "Rice 1kg", priceMinor: 1250, currencyCode: "xyz" })
  })

  it("shows a 'was' price only when the server's original price is higher", () => {
    expect(toCard(product({ variants: [variant("v", 9, {}, 12)] })).wasMinor).toBe(1200)
    expect(toCard(product({ variants: [variant("v", 9, {}, 9)] })).wasMinor).toBeNull()
  })

  it("uses the thumbnail, then the first image, then none", () => {
    expect(toCard(product({ thumbnail: "http://x/t.jpg", images: [{ id: "i", url: "http://x/i.jpg" }] })).imageUrl).toBe("http://x/t.jpg")
    expect(toCard(product({ images: [{ id: "i", url: "http://x/i.jpg" }] })).imageUrl).toBe("http://x/i.jpg")
    expect(toCard(product()).imageUrl).toBeNull()
  })

  it("is sold out only when every variant is", () => {
    const out = (id: string) => variant(id, 5, { inventory_quantity: 0 })
    expect(toCard(product({ variants: [out("a"), out("b")] })).soldOut).toBe(true)
    expect(toCard(product({ variants: [out("a"), variant("b", 5)] })).soldOut).toBe(false)
  })

  it("shows the lowest price of several variants and says it is 'from' only when they differ", () => {
    const many = toCard(product({ variants: [variant("a", 20), variant("b", 12), variant("c", 15)] }))
    expect(many).toMatchObject({ priceMinor: 1200, fromPrice: true })
    expect(toCard(product({ variants: [variant("a", 20), variant("b", 20)] })).fromPrice).toBe(false)
  })

  it("offers the first variant that can be bought, so the add button never adds something sold out", () => {
    const card = toCard(product({ variants: [variant("gone", 5, { inventory_quantity: 0 }), variant("here", 6)] }))
    expect(card.variantId).toBe("here")
  })

  it("says when the shopper has a choice to make (more than one variant), so a card links to the product instead of adding", () => {
    expect(toCard(product()).hasChoice).toBe(false)
    expect(toCard(product({ variants: [variant("a", 5), variant("b", 5)] })).hasChoice).toBe(true)
  })

  it("passes on how many of the offered variant may be added", () => {
    expect(toCard(product({ variants: [variant("a", 5, { inventory_quantity: 3 })] })).maxQuantity).toBe(3)
  })

  it("copes with a product that has no variant (shown, not offered)", () => {
    expect(toCard(product({ variants: [] }))).toMatchObject({ priceMinor: 0, soldOut: true, variantId: null })
  })
})
