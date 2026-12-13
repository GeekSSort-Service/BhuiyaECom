// @vitest-environment jsdom
// The storefront home: hero, category tiles, trust strip, one rail per category that has products, then every product.
// Only the products are required: banners, categories and rails are decoration, so a failure there must not take the page down.
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
// Plain recording functions, not vi.fn: the spy keeps its own copy of a rejection and the runner reports that copy as a failure.
type Query = { limit: number; offset: number; categoryId?: string | string[] }
const api = vi.hoisted(() => ({
  calls: [] as unknown[][],
  products: (async () => ({ products: [], total: 0 })) as (q: Query) => Promise<unknown>,
  banners: (async () => []) as () => Promise<unknown>,
  categories: (async () => []) as () => Promise<unknown>,
}))
vi.mock("@/shop/catalogue/products", () => ({
  listProducts: (...args: unknown[]) => {
    api.calls.push(args)
    return api.products(args[0] as Query)
  },
}))
vi.mock("@/shop/home/banners", () => ({ listBanners: () => api.banners() }))
vi.mock("@/shop/catalogue/categories", () => ({ listCategories: () => api.categories() }))

import Home from "./page"

const card = (n: number) => ({
  id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null,
  currencyCode: "usd", fromPrice: false, soldOut: false, variantId: `variant_${n}`,
})
const category = (id: string, name: string) => ({ id, name, handle: name.toLowerCase(), children: [] })
const banner = (over = {}) => ({ id: "b1", title: "Fruit week", image: "https://x/y.jpg", image_mobile: null, link: "/category/fruit", button_label: null, placement: "slide", ...over })

describe("storefront home", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.products = async () => ({ products: [card(1), card(2)], total: 2 })
    api.banners = async () => []
    api.categories = async () => []
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  it("has one h1 (the products section, where the skip link lands) and shows the products the API returned", async () => {
    render(await Home())
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
    const products = document.getElementById("products") as HTMLElement
    expect(within(products).getByRole("heading", { level: 1, name: "All products" })).toHaveAttribute("id", "content")
    expect(within(products).getAllByRole("article")).toHaveLength(2)
  })

  it("asks for the first page of everything and passes the shopper's address on", async () => {
    await Home()
    expect(api.calls[0]).toEqual([{ limit: 24, offset: 0 }, { clientIp: "203.0.113.9" }])
  })

  it("shows the brand panel when there are no banners, so the first screen is never empty", async () => {
    render(await Home())
    expect(screen.getByRole("heading", { level: 2, name: /your bhuiya shop/i })).toBeInTheDocument()
  })

  it("shows the owner's slides, and only those with the slide placement", async () => {
    api.banners = async () => [banner(), banner({ id: "b2", title: "Strip", placement: "strip" })]
    render(await Home())
    expect(screen.getByRole("region", { name: "Highlights" })).toBeInTheDocument()
    expect(screen.queryByRole("heading", { name: /your bhuiya shop/i })).not.toBeInTheDocument()
  })

  it("shows category tiles and a trust strip", async () => {
    api.categories = async () => [category("c1", "Fruit"), category("c2", "Eggs")]
    render(await Home())
    expect(screen.getByRole("heading", { level: 2, name: "Shop by category" })).toBeInTheDocument()
    expect(screen.getByRole("list", { name: "Why shop with us" })).toBeInTheDocument()
  })

  it("makes a rail for each category that has products, at most three, and leaves out empty ones", async () => {
    api.categories = async () => [category("c1", "Fruit"), category("c2", "Eggs"), category("c3", "Rice"), category("c4", "Tea"), category("c5", "Milk")]
    api.products = async (q) => (q.categoryId === "c2" || q.categoryId === undefined ? { products: [], total: 0 } : { products: [card(7)], total: 1 })
    render(await Home())
    const railCalls = api.calls.filter((c) => (c[0] as Query).categoryId)
    expect(railCalls.length).toBeLessThanOrEqual(4)
    expect(screen.queryByRole("heading", { level: 2, name: "Eggs" })).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 2, name: "Fruit" })).toBeInTheDocument()
    expect(screen.getAllByRole("link", { name: /see all/i }).length).toBeLessThanOrEqual(3)
  })

  it("fills a department's rail from its sub-categories too", async () => {
    api.categories = async () => [{ ...category("c1", "Drinks"), children: [{ id: "c1a", name: "Water", handle: "water" }] }]
    await Home()
    expect(api.calls.map((c) => (c[0] as Query).categoryId).filter(Boolean)).toEqual([["c1", "c1a"]])
  })

  it("puts the deals poster beside the first rail, with the other categories as links above it", async () => {
    api.categories = async () => [category("c1", "Fruit"), category("c2", "Eggs")]
    api.banners = async () => [banner({ id: "p1", title: "Big sale poster", placement: "deals", image: "https://x/poster.jpg", link: "/category/fruit" })]
    render(await Home())
    const poster = screen.getByRole("img", { name: "Big sale poster" })
    expect(poster.closest("a")).toHaveAttribute("href", "/category/fruit")
    expect(poster.closest("section")).toHaveAttribute("data-variant", "deal")
    const chips = within(poster.closest("section") as HTMLElement).getByRole("list", { name: "" })
    expect(within(chips).getByRole("link", { name: "Eggs" })).toHaveAttribute("href", "/category/eggs")
  })

  it("keeps every rail plain when no deals poster is uploaded", async () => {
    api.categories = async () => [category("c1", "Fruit")]
    render(await Home())
    expect(document.querySelector('[data-variant="deal"]')).toBeNull()
  })

  it("shows a wide strip banner after each rail, in order, and ignores a strip without a picture", async () => {
    api.categories = async () => [category("c1", "Fruit"), category("c2", "Eggs")]
    api.banners = async () => [
      banner({ id: "s1", title: "First strip", placement: "strip", link: null }),
      banner({ id: "s2", title: "No picture", placement: "strip", image: "", link: null }),
      banner({ id: "s3", title: "Second strip", placement: "strip", link: null }),
    ]
    render(await Home())
    const names = screen.getAllByRole("img").map((img) => img.getAttribute("alt"))
    expect(names.filter((n) => n?.includes("strip"))).toEqual(["First strip", "Second strip"])
    const rails = [...document.querySelectorAll("section.rail")]
    const first = screen.getByRole("img", { name: "First strip" })
    expect(rails[0].compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(rails[1].compareDocumentPosition(first) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()
  })

  it("still shows the products when the banners, the categories or a rail cannot be read", async () => {
    api.banners = async () => { throw new Error("banners down") }
    api.categories = async () => { throw new Error("categories down") }
    render(await Home())
    expect(within(document.getElementById("products") as HTMLElement).getAllByRole("article")).toHaveLength(2)
  })

  it("drops a rail whose read failed but keeps the others", async () => {
    api.categories = async () => [category("c1", "Fruit"), category("c2", "Eggs")]
    api.products = async (q) => {
      if (q.categoryId === "c1") throw new Error("rail down")
      return q.categoryId ? { products: [card(7)], total: 1 } : { products: [card(1)], total: 1 }
    }
    render(await Home())
    expect(screen.queryByRole("heading", { level: 2, name: "Fruit" })).not.toBeInTheDocument()
    expect(screen.getByRole("heading", { level: 2, name: "Eggs" })).toBeInTheDocument()
  })

  it("lets a failure to read the products reach the error page instead of showing an empty shop", async () => {
    api.products = async () => { throw new Error("down") }
    await expect(Home()).rejects.toMatchObject({ message: "down" })
  })
})
