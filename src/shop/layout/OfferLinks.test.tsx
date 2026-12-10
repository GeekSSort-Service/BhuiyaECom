// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const path = vi.hoisted(() => ({ now: "/" }))
vi.mock("next/navigation", () => ({ usePathname: () => path.now }))

import { offerLinks } from "./offers"
import { OfferLinks } from "./OfferLinks"

const all = offerLinks({ popular: true, packs: true, collections: [{ title: "Winter Essentials", handle: "winter" }] })

describe("OfferLinks", () => {
  beforeEach(() => {
    path.now = "/"
  })

  it("is its own labelled navigation of links to the offer pages", () => {
    render(<OfferLinks links={all} />)
    const nav = screen.getByRole("navigation", { name: "Offers" })
    expect(within(nav).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Deals", "/deals"],
      ["New arrivals", "/new"],
      ["Popular", "/popular"],
      ["Value packs", "/packs"],
      ["Winter Essentials", "/collections/winter"],
    ])
  })

  it("marks the page the shopper is on, and no other", () => {
    path.now = "/new"
    render(<OfferLinks links={all} />)
    expect(screen.getByRole("link", { name: "New arrivals" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Deals" })).not.toHaveAttribute("aria-current")
  })

  it("marks a collection when the shopper is on it", () => {
    path.now = "/collections/winter"
    render(<OfferLinks links={all} />)
    expect(screen.getByRole("link", { name: "Winter Essentials" })).toHaveAttribute("aria-current", "page")
  })

  it("marks nothing on a page outside the row (home, a category)", () => {
    path.now = "/category/food"
    render(<OfferLinks links={all} />)
    expect(document.querySelector("[aria-current]")).toBeNull()
  })

  it("shows nothing when there are no links", () => {
    const { container } = render(<OfferLinks links={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})
