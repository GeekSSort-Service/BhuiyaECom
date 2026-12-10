import { describe, expect, it } from "vitest"
import { toBundle, type StoreBundle } from "./bundle"

const raw = (over: Partial<StoreBundle> = {}): StoreBundle => ({
  id: "bnd_1", title: "Weekend pack", handle: "weekend-pack", description: "Rice and oil.", image: null, badge: "Save 13%", theme: "gold",
  discount_type: "percent", discount_value: 13,
  lines: [
    { product_id: "prod_1", variant_id: "variant_1", quantity: 1, title: "Rice 5kg", variant_title: "5 kg", handle: "rice-5kg", thumbnail: "https://shop/r.webp", unit_price: 32.9, bundle_unit_price: 28.62, in_stock: true },
    { product_id: "prod_2", variant_id: "variant_2", quantity: 2, title: "Cooking oil 2L", variant_title: "Default", handle: "oil", thumbnail: null, unit_price: 21.5, bundle_unit_price: 18.7, in_stock: true },
  ],
  original_total: 75.9, bundle_total: 66.02, saving: 9.88, saving_percent: 13, available: true,
  ...over,
})

describe("toBundle", () => {
  it("makes the money minor units, once, and keeps the parts in order", () => {
    const bundle = toBundle(raw())
    expect(bundle).toMatchObject({ id: "bnd_1", title: "Weekend pack", badge: "Save 13%", originalMinor: 7590, totalMinor: 6602, savingMinor: 988, savingPercent: 13, available: true })
    expect(bundle.parts).toHaveLength(2)
    expect(bundle.parts[0]).toEqual({ productId: "prod_1", variantId: "variant_1", quantity: 1, title: "Rice 5kg", variantTitle: "5 kg", handle: "rice-5kg", imageUrl: "https://shop/r.webp", unitMinor: 3290, bundleUnitMinor: 2862, inStock: true })
  })

  it("leaves out an option name that says nothing ('Default')", () => {
    expect(toBundle(raw()).parts[1].variantTitle).toBe("")
  })

  it("is not available when any part is out of stock, so the button can say so", () => {
    expect(toBundle(raw({ available: false })).available).toBe(false)
  })
})
