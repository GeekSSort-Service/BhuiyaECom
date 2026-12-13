import { describe, expect, it } from "vitest"
import { glyphFor } from "./glyphs"

// The shop's 12 departments (scripts/seed-categories.mjs), in menu order, and the drawing each should get.
const departments: [string, string][] = [
  ["Rice, Noodles & Tinned Food", "grain"],
  ["Cooking & Baking", "pot"],
  ["Breakfast, Tea & Coffee", "cup"],
  ["Drinks", "bottle"],
  ["Biscuits & Snacks", "biscuit"],
  ["Lollies & Chocolate", "sweet"],
  ["Frozen, Meat & Dairy", "frozen"],
  ["Bakery & Fresh Food", "bread"],
  ["Health, Beauty & Baby", "care"],
  ["Cleaning, Laundry & Tissue", "clean"],
  ["Kitchen & Home", "home"],
  ["Clothing, School & Toys", "shirt"],
]

describe("glyphFor", () => {
  it.each(departments)("gives %s its own drawing (%s)", (name, glyph) => {
    expect(glyphFor(name)).toBe(glyph)
  })

  it("gives every department a different drawing, so the menu can be scanned by picture", () => {
    expect(new Set(departments.map(([name]) => glyphFor(name))).size).toBe(departments.length)
  })

  it("still finds the older drawings by their words", () => {
    expect(glyphFor("Fresh fruits")).toBe("fruit")
    expect(glyphFor("Eggs")).toBe("egg")
    expect(glyphFor("Baby care")).toBe("baby")
  })

  it("has none for a name it does not know (the first letter is shown)", () => {
    expect(glyphFor("zebra goods")).toBeNull()
  })
})
