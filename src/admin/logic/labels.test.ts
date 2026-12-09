import { afterEach, describe, expect, it, vi } from "vitest"
import { MOST_LABELS, REMEMBERED, rememberedSize, sheet } from "./labels"

const soap = { variant_id: "a", barcode: "2000000000015" }
const oil = { variant_id: "b", barcode: "8901234" }

describe("a sheet of labels", () => {
  it("repeats each product as many times as asked, in the order asked", () => {
    const labels = sheet(
      [
        { variant: "b", count: 2 },
        { variant: "a", count: 1 },
      ],
      [soap, oil],
    )
    expect(labels.map((l) => l.variant_id)).toEqual(["b", "b", "a"])
  })

  it("leaves out a product the server did not return, and counts below one", () => {
    expect(sheet([{ variant: "x", count: 3 }, { variant: "a", count: 0 }, { variant: "a", count: -2 }], [soap])).toEqual([])
    expect(sheet([{ variant: "a", count: 2.7 }], [soap])).toHaveLength(2)
  })

  it("never holds more than the most labels", () => {
    expect(sheet([{ variant: "a", count: MOST_LABELS + 50 }, { variant: "b", count: 5 }], [soap, oil])).toHaveLength(MOST_LABELS)
  })
})

describe("the label size", () => {
  afterEach(() => vi.unstubAllGlobals())

  it("is the small one until another is chosen, and a stored value that is not a size is ignored", () => {
    const kept = new Map<string, string>()
    vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v) })
    expect(rememberedSize()).toBe("38x25")
    kept.set(REMEMBERED, "50x30")
    expect(rememberedSize()).toBe("50x30")
    kept.set(REMEMBERED, "99x99")
    expect(rememberedSize()).toBe("38x25")
  })

  it("is the small one when the browser keeps nothing", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("private window") } })
    expect(rememberedSize()).toBe("38x25")
  })
})
