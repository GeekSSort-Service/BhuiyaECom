import { describe, expect, it } from "vitest"
import { barcodeProblem, nextBox, offerNewProduct, placeInSquare } from "./entry"

describe("Enter in a product form", () => {
  const boxes = ["barcode", "name", "price", "cost"]

  it("moves to the next box", () => {
    expect(nextBox(boxes, "barcode")).toBe("name")
    expect(nextBox(boxes, "price")).toBe("cost")
  })

  it("has nowhere to go from the last box, so the product is saved", () => {
    expect(nextBox(boxes, "cost")).toBeNull()
  })

  it("stays put for something that is not one of the boxes", () => {
    expect(nextBox(boxes, "photo")).toBeNull()
  })
})

describe("a barcode as typed", () => {
  it("may be left empty, or be 4 to 64 characters", () => {
    expect(barcodeProblem("")).toBe(false)
    expect(barcodeProblem("  ")).toBe(false)
    expect(barcodeProblem("1234")).toBe(false)
    expect(barcodeProblem("8".repeat(64))).toBe(false)
  })

  it("is refused when shorter or longer", () => {
    expect(barcodeProblem("123")).toBe(true)
    expect(barcodeProblem("8".repeat(65))).toBe(true)
  })
})

describe("a photo fitted into a square", () => {
  it("is centred, as large as fits inside the margin, never stretched", () => {
    expect(placeInSquare(2400, 1200, 1200)).toEqual({ x: 48, y: 324, w: 1104, h: 552 })
    expect(placeInSquare(1200, 2400, 1200)).toEqual({ x: 324, y: 48, w: 552, h: 1104 })
  })

  it("enlarges a small photo at most twice", () => {
    expect(placeInSquare(100, 100, 1200)).toEqual({ x: 500, y: 500, w: 200, h: 200 })
  })
})

describe("Inventory after a scan", () => {
  it("offers to add a barcode no product has", () => {
    expect(offerNewProduct("8901234567890", 0, false)).toBe("8901234567890")
    expect(offerNewProduct(" 880001 12 ", 0, false)).toBeNull()
  })

  it("offers nothing for a name, a found product, or while a filter could be hiding it", () => {
    expect(offerNewProduct("soap", 0, false)).toBeNull()
    expect(offerNewProduct("8901234567890", 1, false)).toBeNull()
    expect(offerNewProduct("8901234567890", 0, true)).toBeNull()
  })
})
