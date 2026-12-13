// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
// a plain function, not vi.fn: the spy keeps its own copy of a rejection and the runner reports that copy as a failure
const api = vi.hoisted(() => ({ answer: (async () => []) as () => Promise<unknown> }))
vi.mock("@/shop/catalogue/categories", () => ({ listCategories: () => api.answer() }))
const offer = vi.hoisted(() => ({ now: { popular: false, packs: false, collections: [] as { title: string; handle: string }[] } }))
vi.mock("./onOffer", () => ({ onOffer: async () => offer.now }))
vi.mock("next/navigation", () => ({ usePathname: () => "/" }))

import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { SiteHeader } from "./SiteHeader"

// the header holds the bag button, so it is always rendered inside the shop's bag
const inBag = (ui: React.ReactNode) => <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>{ui}</BagProviders>

describe("SiteHeader", () => {
  beforeEach(() => {
    api.answer = async () => [{ id: "a", name: "Food", handle: "food", children: [] }]
    offer.now = { popular: false, packs: false, collections: [] }
  })

  it("leaves the skip link to the page layout, which puts it before the top bar as well", async () => {
    render(inBag(await SiteHeader()))
    expect(screen.queryByRole("link", { name: /skip to content/i })).not.toBeInTheDocument()
  })

  it("has the shop name as a link home, the search, and the categories", async () => {
    render(inBag(await SiteHeader()))
    expect(screen.getByRole("banner")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Bhuiya" })).toHaveAttribute("href", "/")
    expect(screen.getByRole("search")).toBeInTheDocument()
    expect(screen.getByRole("navigation", { name: "Categories" })).toBeInTheDocument()
  })

  it("still shows the brand and the search when the categories cannot be read: a failing menu must not take the shop down", async () => {
    api.answer = async () => {
      throw new Error("down")
    }
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    render(inBag(await SiteHeader()))
    expect(screen.getByRole("search")).toBeInTheDocument()
    expect(screen.queryByRole("navigation", { name: "Categories" })).not.toBeInTheDocument()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it("has the offer pages under the search, with popular, value packs and the owner's collections only when the shop has them", async () => {
    render(inBag(await SiteHeader()))
    const names = () => screen.getAllByRole("link").filter((a) => a.closest("nav")?.getAttribute("aria-label") === "Offers").map((a) => a.textContent)
    expect(names()).toEqual(["Deals", "New arrivals"])
    cleanup()
    offer.now = { popular: true, packs: true, collections: [{ title: "Winter Essentials", handle: "winter" }] }
    render(inBag(await SiteHeader()))
    expect(names()).toEqual(["Deals", "New arrivals", "Popular", "Value packs", "Winter Essentials"])
  })

  it("has the bag in its actions area: a link to the bag page", async () => {
    render(inBag(await SiteHeader()))
    expect(screen.getByRole("link", { name: "Your bag" })).toHaveAttribute("href", "/cart")
  })
})
