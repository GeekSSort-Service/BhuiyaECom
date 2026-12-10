import { describe, expect, it } from "vitest"
import { orderParam, sortFrom, SORTS } from "./sort"

describe("sortFrom", () => {
  it("is newest unless the address (?sort=) asks for a known order", () => {
    expect(sortFrom(undefined)).toBe("newest")
    expect(sortFrom("price-low")).toBe("price-low")
    expect(sortFrom("price-high")).toBe("price-high")
  })

  it("is newest for anything made up, and takes the first of several", () => {
    expect(sortFrom("name")).toBe("newest")
    expect(sortFrom("-price")).toBe("newest")
    expect(sortFrom("")).toBe("newest")
    expect(sortFrom(["price-high", "price-low"])).toBe("price-high")
  })
})

describe("orderParam", () => {
  it("is what the server calls each order, and nothing for the default (the server's default is newest first)", () => {
    expect(orderParam("newest")).toBeUndefined()
    expect(orderParam("price-low")).toBe("price")
    expect(orderParam("price-high")).toBe("-price")
  })

  it("lists the choices in the order they are shown, the default first", () => {
    expect(SORTS.map((s) => s.key)).toEqual(["newest", "price-low", "price-high"])
  })
})
