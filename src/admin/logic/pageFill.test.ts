import { describe, expect, it } from "vitest"
import { sectionsFilled } from "./pageFill"

const empty = { highlights: "", who: "", how_to_use: "", ingredients: "", warnings: "", origin: "", importer: "", net_qty: "", batch: "", refill: "", faq: [], videos: [] }

describe("how much of each part of the shop page is written", () => {
  it("is nothing for an empty page", () => {
    expect(sectionsFilled(empty)).toEqual({ text: 0, facts: 0, faq: 0, videos: 0 })
  })

  it("counts the written boxes in each part, ignoring spaces", () => {
    const form = { ...empty, highlights: "Gentle", who: "   ", how_to_use: "Twice a day", origin: "Bangladesh", batch: " B7 ", refill: "30" }
    expect(sectionsFilled(form)).toEqual({ text: 2, facts: 3, faq: 0, videos: 0 })
  })

  it("counts questions with both words and videos with an address", () => {
    const form = {
      ...empty,
      faq: [{ q: "Safe for kids?", a: "Yes" }, { q: "Half written", a: "" }, { q: "", a: "" }],
      videos: [{ url: "https://youtu.be/x", title: "" }, { url: " ", title: "No address" }],
    }
    expect(sectionsFilled(form)).toEqual({ text: 0, facts: 0, faq: 1, videos: 1 })
  })
})
