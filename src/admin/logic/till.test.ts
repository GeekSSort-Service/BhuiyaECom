import { describe, expect, it } from "vitest"
import { lineTax, mostOff, phoneTyped, phoneValid, pointsUsable, preview, quickCash, receiptCode, burstCode, scanBurst, tillParts, trxTyped, trxValid, inBatches, typedQuantity, shownLayout } from "./till"

const off = { on: false, included: true }

describe("the till's sums", () => {
  it("adds up a plain sale and takes discounts off", () => {
    expect(preview([{ price: 10_000, quantity: 2, rate: 0, off: 0 }], 0, off)).toEqual({ items: 20_000, saving: 0, tax: 0, payable: 20_000 })
    expect(preview([{ price: 10_000, quantity: 3, rate: 0, off: 0 }], 1_000, off).payable).toBe(29_000)
    expect(preview([{ price: 10_000, quantity: 1, rate: 0, off: 5_000 }, { price: 5_000, quantity: 1, rate: 0, off: 0 }], 1_000, off)).toMatchObject({ saving: 6_000, payable: 9_000 })
  })

  it("agrees with the server about tax inside the prices and on top", () => {
    // ৳115 with 15% inside, ৳15 off: ৳100 to pay, ৳13.04 of it tax
    expect(preview([{ price: 11_500, quantity: 1, rate: 1_500, off: 0 }], 1_500, { on: true, included: true })).toMatchObject({ payable: 10_000, tax: 1_304 })
    // ৳100 with 15% on top, ৳15 off: still ৳100, never ৳97.75
    expect(preview([{ price: 10_000, quantity: 1, rate: 1_500, off: 0 }], 1_500, { on: true, included: false })).toMatchObject({ payable: 10_000, tax: 1_304 })
    expect(lineTax(10_000, 1_500, false)).toBe(1_500)
    expect(lineTax(10_000, 0, false)).toBe(0)
  })

  it("keeps a cashier within the limit, in whole taka", () => {
    expect(mostOff(99_900, 1_000 / 100)).toBe(9_900)
    expect(mostOff(100_000, null)).toBe(100_000)
  })

  it("offers the likely notes", () => {
    expect(quickCash(25_050)).toEqual([25_050, 30_000, 50_000, 100_000])
    expect(quickCash(50_000)).toEqual([50_000, 100_000])
    expect(quickCash(0)).toEqual([])
  })

  it("reads receipts, bKash IDs and phone numbers as they are typed", () => {
    expect(receiptCode(" kc209 ")).toBe("KC-209")
    expect(receiptCode("KC-12")).toBe("KC-12")
    expect(receiptCode("8901234")).toBeNull()
    expect(trxTyped("ab12-cd34 ef")).toBe("AB12CD34EF")
    expect(trxValid("AB12CD3")).toBe(false)
    expect(phoneTyped("০১৮১২-৩৪৫৬৭৮")).toBe("01812345678")
    expect(phoneValid("01812345678")).toBe(true)
    expect(phoneValid("01212345678")).toBe(false)
  })
})

describe("points at the till", () => {
  const rules = { points: 600, point_taka: 2, min_redeem: 500 }
  it("uses the whole balance, or as many as the sale takes", () => {
    expect(pointsUsable(rules, 200_000)).toBe(600)
    // a ৳1,001 sale: 500 points of ৳2
    expect(pointsUsable(rules, 100_100)).toBe(500)
  })
  it("uses nothing under the minimum", () => {
    expect(pointsUsable({ ...rules, points: 499 }, 200_000)).toBe(0)
    expect(pointsUsable({ ...rules, points: 0, min_redeem: 0 }, 200_000)).toBe(0)
  })
})

describe("a scanner typing", () => {
  it("is six keys or more, each within 40 ms", () => {
    expect(scanBurst([0, 10, 20, 30, 40, 50])).toBe(true)
    expect(scanBurst([0, 10, 20, 30, 40])).toBe(false)
    expect(scanBurst([0, 150, 300, 450, 600, 750])).toBe(false)
    // a person typed first, then the scanner
    expect(scanBurst([0, 400, 900, 910, 920, 930, 940, 950])).toBe(true)
  })
})

describe("where the till's parts sit on a small screen", () => {
  it("keeps the products on screen while paying and after the sale: the pay and done steps open over them", () => {
    expect(tillParts("products")).toEqual({ products: "shown", side: "hidden", sheet: false })
    expect(tillParts("pay")).toEqual({ products: "shown", side: "shown", sheet: true })
    expect(tillParts("done")).toEqual({ products: "shown", side: "shown", sheet: true })
  })
})

describe("a keyboard-mode scanner's typing", () => {
  const typed = (text: string, gap: number) => [...text].map((key, n) => ({ key, at: n * gap }))

  it("is a code when six or more keys came within moments", () => {
    expect(burstCode(typed("8901234567890", 8))).toBe("8901234567890")
  })

  it("is only the fast part, not what a person typed before it", () => {
    expect(burstCode([{ key: "1", at: 0 }, ...typed("8901234567890", 8).map((k) => ({ ...k, at: k.at + 900 }))])).toBe("8901234567890")
  })

  it("is nothing for a person's typing or a short number", () => {
    expect(burstCode(typed("8901234567890", 120))).toBeNull()
    expect(burstCode(typed("120", 8))).toBeNull()
  })
})

// the server gives back at most 24 products for one request: a longer held sale is asked for in pieces
describe("inBatches", () => {
  it("keeps every one, in order, in pieces no longer than asked", () => {
    const ids = Array.from({ length: 100 }, (_, i) => `id${i}`)
    const batches = inBatches(ids, 24)
    expect(batches.map((b) => b.length)).toEqual([24, 24, 24, 24, 4])
    expect(batches.flat()).toEqual(ids)
  })

  it("asks nothing for nothing, once for a short list", () => {
    expect(inBatches([], 24)).toEqual([])
    expect(inBatches(["a"], 24)).toEqual([["a"]])
  })
})

describe("typedQuantity", () => {
  it("takes a whole number of pieces, Bangla digits too", () => {
    expect(typedQuantity("100", null)).toEqual({ quantity: 100, capped: false })
    expect(typedQuantity(" ৫ ", 10)).toEqual({ quantity: 5, capped: false })
    expect(typedQuantity("007", null)).toEqual({ quantity: 7, capped: false })
  })

  it("never sells more than there is, or than 999", () => {
    expect(typedQuantity("50", 12)).toEqual({ quantity: 12, capped: true })
    expect(typedQuantity("999", null)).toEqual({ quantity: 999, capped: false })
  })

  it("leaves the line as it was for anything else, a barcode among them", () => {
    for (const typed of ["", "0", "-3", "2.5", "ten", "1000", "8901000000012"]) expect(typedQuantity(typed, 20), typed).toBeNull()
    expect(typedQuantity("3", 0)).toBeNull()
  })
})

describe("shownLayout", () => {
  it("is what the owner chose on a wide computer screen", () => {
    expect(shownLayout("tiles", 1440)).toBe("tiles")
    expect(shownLayout("list", 1440)).toBe("list")
    expect(shownLayout("one_screen", 1440)).toBe("one_screen")
  })

  it("is what fits when the screen is smaller: a phone has the tiles, a narrow computer pays as a next step", () => {
    for (const chosen of ["tiles", "list", "one_screen"]) expect(shownLayout(chosen, 390)).toBe("tiles")
    expect(shownLayout("list", 1024)).toBe("list")
    expect(shownLayout("one_screen", 1199)).toBe("list")
    expect(shownLayout("one_screen", 1200)).toBe("one_screen")
  })

  it("is the tiles for anything it does not know", () => {
    expect(shownLayout("holograms", 1440)).toBe("tiles")
    expect(shownLayout("", 1440)).toBe("tiles")
  })
})
