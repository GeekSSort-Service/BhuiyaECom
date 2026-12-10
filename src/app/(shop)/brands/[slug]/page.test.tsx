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
  brand: (async () => null) as () => Promise<unknown>,
  products: (async () => ({ products: [], total: 0 })) as (q: Query) => Promise<unknown>,
}))
vi.mock("@/shop/catalogue/collections", () => ({
  findBrand: (handle: string) => { api.asked.push(handle); return api.brand() },
  listCollectionProducts: (...a: unknown[]) => { api.calls.push(a); return api.products(a[0] as Query) },
}))

import BrandPage, { generateMetadata } from "./page"

const card = (n: number) => ({ id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null, currencyCode: "pgk", fromPrice: false, soldOut: false, variantId: `v${n}` })
const brand = { id: "pcol_9", title: "Sample Brand", handle: "sample-brand", description: null }
const open = (slug = "sample-brand", query: { page?: string; sort?: string; stock?: string; sale?: string } = {}) => BrandPage({ params: Promise.resolve({ slug }), searchParams: Promise.resolve(query) })

describe("brand page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.asked.length = 0
    api.brand = async () => brand
    api.products = async () => ({ products: [card(1), card(2)], total: 2 })
  })

  it("shows the brand's name as the one h1 and its products", async () => {
    render(await open())
    expect(screen.getByRole("heading", { level: 1, name: "Sample Brand" })).toHaveAttribute("id", "content")
    expect(screen.getByRole("list", { name: "Sample Brand" })).toBeInTheDocument()
    expect(screen.getAllByRole("article")).toHaveLength(2)
  })

  it("shows the brand's description when it has one", async () => {
    api.brand = async () => ({ ...brand, description: "Made in Lae." })
    render(await open())
    expect(screen.getByText("Made in Lae.")).toBeInTheDocument()
  })

  it("names the tab after the brand", async () => {
    expect(await generateMetadata({ params: Promise.resolve({ slug: "sample-brand" }), searchParams: Promise.resolve({}) })).toMatchObject({ title: "Sample Brand" })
  })

  it("asks for the first 24 of the brand's products with the shopper's address", async () => {
    await open()
    expect(api.asked).toEqual(["sample-brand"])
    expect(api.calls).toEqual([[{ collectionId: "pcol_9", limit: 24, offset: 0, inStock: false, onSale: false }, { clientIp: "203.0.113.9" }]])
  })

  it("keeps the brand's address on the sort, filter and page links", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open("sample-brand", { stock: "1" }))
    expect(screen.getByRole("link", { name: "In stock" })).toHaveAttribute("href", "/brands/sample-brand")
    expect(screen.getByRole("link", { name: "Price: low to high" })).toHaveAttribute("href", "/brands/sample-brand?sort=price-low&stock=1")
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/brands/sample-brand?stock=1&page=2")
  })

  it("says so plainly when the brand has no products", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open())
    expect(screen.getByText("No products from this brand yet.")).toBeInTheDocument()
  })

  it("is the shop's 404 for a brand that does not exist", async () => {
    api.brand = async () => null
    await expect(open("nope")).rejects.toThrow("NEXT_NOT_FOUND")
  })
})
