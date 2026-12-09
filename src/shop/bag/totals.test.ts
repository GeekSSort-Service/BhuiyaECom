import { describe, expect, it } from "vitest"
import { bagLine, bagOf } from "@/shop/testing/bag-fixtures"
import { bagTotals } from "./totals"

describe("bagTotals", () => {
  it("takes the server's sums as they are, and leaves delivery open until checkout", () => {
    const bag = bagOf([bagLine(1, { quantity: 2, lineMinor: 2000 })], { discountMinor: 300, totalMinor: 1700, promoCode: "SAVE3" })
    expect(bagTotals(bag)).toEqual({
      itemsMinor: 2000, discountMinor: 300, deliveryMinor: null, totalMinor: 1700, savedMinor: 0, currencyCode: "pgk", promoCode: "SAVE3", count: 2,
    })
  })

  it("adds up what the shopper saves against the regular prices: (regular - now) x quantity, per line", () => {
    const bag = bagOf([
      bagLine(1, { unitMinor: 800, wasUnitMinor: 1000, quantity: 3, lineMinor: 2400 }),
      bagLine(2, { unitMinor: 500, wasUnitMinor: null, quantity: 1, lineMinor: 500 }),
      bagLine(3, { unitMinor: 150, wasUnitMinor: 199, quantity: 2, lineMinor: 300 }),
    ])
    expect(bagTotals(bag).savedMinor).toBe(600 + 98)
  })
})
