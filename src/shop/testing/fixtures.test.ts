import { describe, expect, it } from "vitest"
import { banner, card, cards, category, detail, sampleImage } from "./fixtures"

describe("fixtures", () => {
  it("makes a card with the shape the shop uses, a different one for each number", () => {
    expect(card(1)).toMatchObject({ id: "prod_1", handle: "product-1", title: "Product 1", soldOut: false, wasMinor: null })
    expect(card(2).id).not.toBe(card(1).id)
  })

  it("lets a test change only what it cares about", () => {
    expect(card(1, { soldOut: true, variantId: null })).toMatchObject({ soldOut: true, variantId: null, title: "Product 1" })
  })

  it("makes a list of cards, numbered from 1", () => {
    expect(cards(3).map((c) => c.id)).toEqual(["prod_1", "prod_2", "prod_3"])
  })

  it("makes a category tree node and a banner and a product detail with sensible defaults", () => {
    expect(category("rice", "Rice")).toEqual({ id: "pcat_rice", name: "Rice", handle: "rice", children: [] })
    expect(banner()).toMatchObject({ placement: "slide", image: expect.stringMatching(/^data:image\/svg\+xml/) })
    expect(detail()).toMatchObject({ title: "Product", hasChoice: false, soldOut: false })
  })

  it("draws a picture as a data address, safe to put in a page: the label is escaped, never markup", () => {
    const url = sampleImage('<script>"x"</script>', "#F4B63B")
    expect(url.startsWith("data:image/svg+xml")).toBe(true)
    const svg = decodeURIComponent(url.split(",").slice(1).join(","))
    expect(svg).not.toContain("<script>")
    expect(svg).toContain("&lt;script&gt;")
  })
})
