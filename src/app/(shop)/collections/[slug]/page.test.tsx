// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))
type Query = { collectionId: string; limit: number; offset: number; order?: string; inStock?: boolean; onSale?: boolean }
const api = vi.hoisted(() => ({
  calls: [] as unknown[][],
  asked: [] as string[],
  collection: (async () => null) as () => Promise<unknown>,
  products: (async () => ({ products: [], total: 0 })) as (q: Query) => Promise<unknown>,
}))
vi.mock("@/shop/catalogue/collections", () => ({
  findCollection: (handle: string) => { api.asked.push(handle); return api.collection() },
  listCollectionProducts: (...a: unknown[]) => { api.calls.push(a); return api.products(a[0] as Query) },
}))

import CollectionPage, { generateMetadata } from "./page"

const card = (n: number) => ({ id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null, currencyCode: "pgk", fromPrice: false, soldOut: false, variantId: `v${n}` })
const staples = { id: "pcol_1", title: "Pantry staples", handle: "pantry-staples", description: "Rice, flour and oil." }
const open = (slug = "pantry-staples", query: { page?: string; sort?: string; stock?: string; sale?: string } = {}) => CollectionPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) })

describe("collection page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.asked.length = 0
    api.collection = async () => staples
    api.products = async () => ({ products: [card(1), card(2)], total: 2 })
  })

  it("shows the collection's title as the one h1, its description and its products", async () => {
    render(await open())
    expect(screen.getByRole("heading", { level: 1, name: "Pantry staples" })).toHaveAttribute("id", "content")
    expect(screen.getByText("Rice, flour and oil.")).toBeInTheDocument()
    expect(screen.getByRole("list", { name: "Pantry staples" })).toBeInTheDocument()
    expect(screen.getAllByRole("article")).toHaveLength(2)
  })

  it("names the tab after the collection", async () => {
    expect(await generateMetadata({ params: Promise.resolve({ slug: "pantry-staples" }), searchParams: Promise.resolve({}) })).toMatchObject({ title: "Pantry staples" })
  })

  it("has no description paragraph when the collection has none", async () => {
    api.collection = async () => ({ ...staples, description: null })
    const { container } = render(await open())
    expect(container.querySelector(".list-intro")).toBeNull()
  })

  it("looks the decoded slug up and asks for the first 24 of its products with the shopper's address", async () => {
    await open("pantry%20staples")
    expect(api.asked).toEqual(["pantry staples"])
    expect(api.calls).toEqual([[{ collectionId: "pcol_1", limit: 24, offset: 0, inStock: false, onSale: false }, { clientIp: "203.0.113.9" }]])
  })

  it("lets the shopper sort and filter, and keeps both on the page links", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open("pantry-staples", { page: "2", sort: "price-low", sale: "1" }))
    expect(api.calls[0][0]).toMatchObject({ order: "price", onSale: true, offset: 24 })
    expect(screen.getByRole("link", { name: "On sale" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "On sale" })).toHaveAttribute("href", "/collections/pantry-staples?sort=price-low")
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/collections/pantry-staples?sort=price-low&sale=1&page=3")
  })

  it("says so plainly when the collection has no products, with no sort to pick", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open())
    expect(screen.getByText("No products in this collection yet.")).toBeInTheDocument()
    expect(screen.queryByRole("navigation", { name: "Sort by" })).not.toBeInTheDocument()
  })

  it("is the shop's 404 for a collection that does not exist or a slug that is not valid", async () => {
    api.collection = async () => null
    await expect(open("nope")).rejects.toThrow("NEXT_NOT_FOUND")
    await expect(open("%E0%A4%A")).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("lets a failed read of the products reach the error page", async () => {
    api.products = async () => { throw new Error("down") }
    await expect(open()).rejects.toThrow("down")
  })
})
