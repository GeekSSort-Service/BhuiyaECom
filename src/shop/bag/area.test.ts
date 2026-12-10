import { describe, expect, it } from "vitest"
import { bagLine, bagOf } from "@/shop/testing/bag-fixtures"
import { areaDelivery, bagStep, parseArea } from "./area"

const fees = { insideMinor: 750, outsideMinor: 1500, freeOverMinor: 10_000 }
const bag = (itemsMinor: number, discountMinor = 0) => bagOf([bagLine(1, { lineMinor: itemsMinor })], { discountMinor })

describe("parseArea", () => {
  it("reads only the two areas the shop knows, anything else is no area yet", () => {
    expect(parseArea("pom")).toBe("pom")
    expect(parseArea("png")).toBe("png")
    expect(parseArea("dhaka")).toBeNull()
    expect(parseArea(undefined)).toBeNull()
  })
})

describe("areaDelivery (the fee checkout will charge, by the server's own rule)", () => {
  it("knows no fee until an area is chosen, or when the shop's charges could not be read", () => {
    expect(areaDelivery(bag(2000), fees, null).deliveryMinor).toBeNull()
    expect(areaDelivery(bag(2000), null, "pom").deliveryMinor).toBeNull()
  })

  it("charges the inside fee for Port Moresby and the outside fee for the rest of the country", () => {
    expect(areaDelivery(bag(2000), fees, "pom").deliveryMinor).toBe(750)
    expect(areaDelivery(bag(2000), fees, "png").deliveryMinor).toBe(1500)
  })

  it("is free once the items after the discount reach the threshold, and says how much is left before that", () => {
    expect(areaDelivery(bag(10_000), fees, "png")).toMatchObject({ deliveryMinor: 0, freeLeftMinor: 0 })
    // 10,500 of items less a 1,000 discount is 9,500: 500 short
    expect(areaDelivery(bag(10_500, 1000), fees, "pom")).toMatchObject({ deliveryMinor: 750, freeLeftMinor: 500 })
  })

  it("has no free-delivery line when the owner set no threshold", () => {
    expect(areaDelivery(bag(99_000), { ...fees, freeOverMinor: 0 }, "pom")).toMatchObject({ deliveryMinor: 750, freeLeftMinor: null })
  })
})

describe("bagStep (what the one button does next)", () => {
  it("asks for the area first, then goes to checkout", () => {
    expect(bagStep(bag(1000), null)).toBe("area")
    expect(bagStep(bag(1000), "pom")).toBe("checkout")
  })

  it("asks to remove sold-out lines before anything else", () => {
    const soldOut = bagOf([bagLine(1), bagLine(2, { maxQuantity: 0 })])
    expect(bagStep(soldOut, "pom")).toBe("sold-out")
    expect(bagStep(soldOut, null)).toBe("sold-out")
  })

  it("has nothing to do for an empty bag", () => {
    expect(bagStep(bagOf([]), "pom")).toBe("empty")
  })
})
