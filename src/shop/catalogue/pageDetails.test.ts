import { describe, expect, it } from "vitest"
import { hasPageDetails, readPageDetails } from "./pageDetails"

describe("readPageDetails", () => {
  it("is empty when the product has no page details, and says so", () => {
    expect(hasPageDetails(readPageDetails(undefined))).toBe(false)
    expect(hasPageDetails(readPageDetails({}))).toBe(false)
  })

  it("reads highlights one per line, a line may be 'Title | one sentence'", () => {
    const d = readPageDetails({ kc_highlights: "Cooks in 12 minutes\n\nLong grain | Each grain stays separate.\n   " })
    expect(d.highlights).toEqual([
      { title: null, text: "Cooks in 12 minutes" },
      { title: "Long grain", text: "Each grain stays separate." },
    ])
  })

  it("reads ingredients one per line, a line may be 'Name: what it does'", () => {
    const d = readPageDetails({ kc_ingredients: "Rice\nVitamin B1: keeps the rice nourishing" })
    expect(d.ingredients).toEqual([
      { name: "Rice", note: null },
      { name: "Vitamin B1", note: "keeps the rice nourishing" },
    ])
  })

  it("reads who it is for, how to use and warnings as lines of words", () => {
    const d = readPageDetails({ kc_who: "Families", kc_how_to_use: "Rinse twice.\nBoil 12 minutes.", kc_warnings: "May contain traces of nuts" })
    expect(d.who).toEqual(["Families"])
    expect(d.howToUse).toEqual(["Rinse twice.", "Boil 12 minutes."])
    expect(d.warnings).toEqual(["May contain traces of nuts"])
  })

  it("reads the pack facts as trimmed words, empty ones as null", () => {
    const d = readPageDetails({ kc_net_qty: " 5 kg ", kc_origin: "Papua New Guinea", kc_importer: "", kc_batch: "B-2026-12" })
    expect(d).toMatchObject({ netQty: "5 kg", origin: "Papua New Guinea", importer: null, batch: "B-2026-12" })
  })

  it("reads questions and answers, and skips half-filled ones", () => {
    const d = readPageDetails({ kc_faq: [{ q: "Is it washed?", a: "Yes." }, { q: "No answer", a: "" }, { q: "", a: "No question" }, "junk"] })
    expect(d.faq).toEqual([{ q: "Is it washed?", a: "Yes." }])
  })

  it("ignores values of the wrong kind instead of failing the page", () => {
    const d = readPageDetails({ kc_highlights: 5, kc_faq: "x", kc_origin: { a: 1 }, kc_ingredients: null })
    expect(hasPageDetails(d)).toBe(false)
  })

  it("counts any one part as 'has details'", () => {
    expect(hasPageDetails(readPageDetails({ kc_origin: "PNG" }))).toBe(true)
  })
})
