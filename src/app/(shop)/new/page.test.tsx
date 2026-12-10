// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
type Query = { limit: number; offset: number; order?: string; inStock?: boolean; onSale?: boolean }
const api = vi.hoisted(() => ({
  calls: [] as unknown[][],
  products: (async () => ({ products: [], total: 0 })) as (q: Query) => Promise<unknown>,
}))
vi.mock("@/shop/catalogue/products", () => ({ listProducts: (...a: unknown[]) => { api.calls.push(a); return api.products(a[0] as Query) } }))

import NewPage, { metadata } from "./page"

const card = (n: number) => ({ id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null, currencyCode: "pgk", fromPrice: false, soldOut: false, variantId: `v${n}` })
const open = (query: { page?: string; sort?: string; stock?: string; sale?: string } = {}) => NewPage({ searchParams: Promise.resolve(query) })

describe("new arrivals page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.products = async () => ({ products: [card(1), card(2)], total: 2 })
  })

  it("is called New arrivals, in the tab and as the one h1, and lists the products", async () => {
    expect(metadata.title).toBe("New arrivals")
    render(await open())
    expect(screen.getByRole("heading", { level: 1, name: "New arrivals" })).toHaveAttribute("id", "content")
    expect(screen.getByRole("list", { name: "New arrivals" })).toBeInTheDocument()
    expect(screen.getAllByRole("article")).toHaveLength(2)
  })

  it("asks for the first 24 products, newest first (the server's default order), with the shopper's address", async () => {
    await open()
    expect(api.calls).toEqual([[{ limit: 24, offset: 0, inStock: false, onSale: false }, { clientIp: "203.0.113.9" }]])
  })

  it("stays newest first whatever ?sort= says: a price order would make it the whole catalogue, not what is new", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open({ sort: "price-high" }))
    expect((api.calls[0][0] as Query).order).toBeUndefined()
    expect(screen.queryByRole("navigation", { name: "Sort by" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/new?page=2")
  })

  it("lets the shopper show only what is in stock or on sale, and keeps that on the page links", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open({ stock: "1", sale: "1" }))
    expect(api.calls[0][0]).toMatchObject({ inStock: true, onSale: true })
    expect(screen.getByRole("link", { name: "In stock" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "On sale" })).toHaveAttribute("href", "/new?stock=1")
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/new?stock=1&sale=1&page=2")
  })

  it("says so plainly when the shop has no products, with no filters to pick", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open())
    expect(screen.getByText("No new products yet.")).toBeInTheDocument()
    expect(screen.queryByRole("navigation", { name: "Show only" })).not.toBeInTheDocument()
  })

  it("lets a failed read of the products reach the error page", async () => {
    api.products = async () => { throw new Error("down") }
    await expect(open()).rejects.toThrow("down")
  })
})
