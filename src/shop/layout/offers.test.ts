import { describe, expect, it } from "vitest"
import { isCurrentOffer, offerLinks } from "./offers"

describe("offerLinks", () => {
  it("always has deals and new arrivals, in that order", () => {
    expect(offerLinks({ popular: false, packs: false, collections: [] }).map((l) => l.href)).toEqual(["/deals", "/new"])
  })

  it("adds popular once the shop has a ranking, and value packs once a pack is on offer", () => {
    expect(offerLinks({ popular: true, packs: true, collections: [] }).map((l) => l.href)).toEqual(["/deals", "/new", "/popular", "/packs"])
    expect(offerLinks({ popular: false, packs: true, collections: [] }).map((l) => l.href)).toEqual(["/deals", "/new", "/packs"])
  })

  it("ends with the owner's collections, in the owner's order, by their own title", () => {
    const links = offerLinks({ popular: true, packs: false, collections: [{ title: "Winter Essentials", handle: "winter" }, { title: "Buy & Save More", handle: "buy-save" }] })
    expect(links.map((l) => [l.label, l.href])).toEqual([
      ["Deals", "/deals"],
      ["New arrivals", "/new"],
      ["Popular", "/popular"],
      ["Winter Essentials", "/collections/winter"],
      ["Buy & Save More", "/collections/buy-save"],
    ])
  })

  it("encodes a collection handle in its link", () => {
    expect(offerLinks({ popular: false, packs: false, collections: [{ title: "A", handle: "a b" }] }).at(-1)?.href).toBe("/collections/a%20b")
  })
})

describe("isCurrentOffer", () => {
  it("is the page itself, not a page that only starts with the same letters", () => {
    expect(isCurrentOffer("/new", "/new")).toBe(true)
    expect(isCurrentOffer("/new", "/new/")).toBe(true)
    expect(isCurrentOffer("/new", "/newsletter")).toBe(false)
    expect(isCurrentOffer("/deals", "/")).toBe(false)
  })
})
