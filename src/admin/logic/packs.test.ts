import { describe, expect, it } from "vitest"
import { packsFrom } from "./packs"

describe("pack sizes", () => {
  it("reads whole numbers 1 to 10, sorted and each once", () => {
    expect(packsFrom("3, 1 2,3")).toEqual([1, 2, 3])
    expect(packsFrom("")).toEqual([])
  })

  it("says what is wrong", () => {
    expect(packsFrom("0")).toBe("A pack is a whole number from 1 to 10")
    expect(packsFrom("11")).toBe("A pack is a whole number from 1 to 10")
    expect(packsFrom("1.5")).toBe("A pack is a whole number from 1 to 10")
    expect(packsFrom("1 2 3 4 5 6")).toBe("Offer 5 packs at most")
  })
})
