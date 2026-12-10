import { describe, expect, it } from "vitest"
import { filtersFrom, listHref } from "./listing"

describe("filtersFrom", () => {
  it("is off unless the address says ?stock=1 or ?sale=1 exactly", () => {
    expect(filtersFrom({})).toEqual({ inStock: false, onSale: false })
    expect(filtersFrom({ stock: "1", sale: "1" })).toEqual({ inStock: true, onSale: true })
    expect(filtersFrom({ stock: "yes", sale: "true" })).toEqual({ inStock: false, onSale: false })
    expect(filtersFrom({ stock: ["1", "0"] })).toEqual({ inStock: true, onSale: false })
  })
})

describe("listHref", () => {
  const off = { sort: "newest" as const, inStock: false, onSale: false, page: 1 }

  it("is the bare address for the default list, so the default has one address", () => {
    expect(listHref("/category/rice", off)).toBe("/category/rice")
  })

  it("adds only what is not the default, in a fixed order: sort, stock, sale, page", () => {
    expect(listHref("/category/rice", { sort: "price-low", inStock: true, onSale: true, page: 3 })).toBe("/category/rice?sort=price-low&stock=1&sale=1&page=3")
    expect(listHref("/category/rice", { ...off, onSale: true })).toBe("/category/rice?sale=1")
  })

  it("keeps the words of a search, encoded, and continues with &", () => {
    expect(listHref("/search", { ...off, inStock: true }, "rice & dal")).toBe("/search?q=rice%20%26%20dal&stock=1")
    expect(listHref("/search", off, "rice")).toBe("/search?q=rice")
  })
})
