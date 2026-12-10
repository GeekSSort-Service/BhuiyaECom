import { describe, expect, it } from "vitest"
import { deliveryPriceText, withDelivery } from "./delivery"
import type { SummaryTotals } from "./types"

const totals: SummaryTotals = { currencyCode: "usd", itemsMinor: 5000, count: 3, discountMinor: 500, deliveryMinor: null, totalMinor: 4500 }

describe("deliveryPriceText", () => {
  it("says Free in words for a free option, the price for a paid one, and when the price is told later", () => {
    expect(deliveryPriceText(0, "usd")).toBe("Free")
    expect(deliveryPriceText(1000, "usd")).toBe("$10.00")
    expect(deliveryPriceText(null, "usd")).toBe("Price confirmed when we call")
  })
})

describe("withDelivery (what the summary shows once an option is picked, before the server prices it again)", () => {
  it("adds the picked option's price to the server's total when the server has no delivery yet", () => {
    expect(withDelivery(totals, { id: "a", label: "A", priceMinor: 1000 })).toMatchObject({ deliveryMinor: 1000, totalMinor: 5500 })
  })

  it("swaps the server's delivery for the picked option's price when the shopper changes the zone (the province moved)", () => {
    const priced = { ...totals, deliveryMinor: 700, totalMinor: 5200 }
    expect(withDelivery(priced, { id: "a", label: "A", priceMinor: 1000 })).toMatchObject({ deliveryMinor: 1000, totalMinor: 5500 })
  })

  it("keeps the server's numbers when no option is picked, or when the option has no price", () => {
    expect(withDelivery(totals, { id: "a", label: "A", priceMinor: null })).toBe(totals)
    expect(withDelivery(totals, undefined)).toBe(totals)
  })
})
