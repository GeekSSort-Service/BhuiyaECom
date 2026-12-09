import { describe, expect, it } from "vitest"
import { categoriesFound } from "./categoryFind"

const list = [
  { id: "1", name: "Skin care", parent_id: null },
  { id: "2", name: "Face wash", parent_id: "1" },
  { id: "3", name: "Hair oil", parent_id: null },
  { id: "4", name: "শিশুর যত্ন", parent_id: null },
]

describe("finding a category by typing", () => {
  it("shows all when nothing is typed", () => {
    expect(categoriesFound(list, "").map((c) => c.id)).toEqual(["1", "2", "3", "4"])
    expect(categoriesFound(list, "   ").length).toBe(4)
  })

  it("matches any part of the name, ignoring capitals", () => {
    expect(categoriesFound(list, "CARE").map((c) => c.id)).toEqual(["1"])
    expect(categoriesFound(list, "a").map((c) => c.id)).toEqual(["1", "2", "3"])
  })

  it("needs every typed word", () => {
    expect(categoriesFound(list, "face wash").map((c) => c.id)).toEqual(["2"])
    expect(categoriesFound(list, "face oil")).toEqual([])
  })

  it("works with Bangla", () => {
    expect(categoriesFound(list, "যত্ন").map((c) => c.id)).toEqual(["4"])
  })

  it("keeps a ticked category in the list even when it does not match, so it can be unticked", () => {
    expect(categoriesFound(list, "oil", ["4"]).map((c) => c.id)).toEqual(["3", "4"])
  })
})
