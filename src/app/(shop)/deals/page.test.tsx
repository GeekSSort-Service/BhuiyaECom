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

import DealsPage, { metadata } from "./page"

const card = (n: number) => ({ id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: 1500, currencyCode: "pgk", fromPrice: false, soldOut: false, variantId: `v${n}` })
const open = (query: { page?: string; sort?: string; stock?: string; sale?: string } = {}) => DealsPage({ searchParams: Promise.resolve(query) })

describe("deals page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.products = async () => ({ products: [card(1), card(2)], total: 2 })
  })

  it("is called Deals, in the tab and as the one h1, and shows what is on sale", async () => {
    expect(metadata.title).toBe("Deals")
    render(await open())
    expect(screen.getByRole("heading", { level: 1, name: "Deals" })).toHaveAttribute("id", "content")
    expect(screen.getByRole("list", { name: "Deals" })).toBeInTheDocument()
    expect(screen.getAllByRole("article")).toHaveLength(2)
  })

  it("asks for the first 24 products on sale and passes the shopper's address on", async () => {
    await open()
    expect(api.calls).toEqual([[{ limit: 24, offset: 0, inStock: false, onSale: true }, { clientIp: "203.0.113.9" }]])
  })

  it("always asks for products on sale, whatever ?sale= says, and never puts sale= in its links", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open({ sale: "0" }))
    expect((api.calls[0][0] as Query).onSale).toBe(true)
    expect(screen.queryByRole("link", { name: "On sale" })).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/deals?page=2")
  })

  it("lets the shopper sort by price: asks the server for that order, ticks the choice, and keeps it on the page links", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open({ page: "2", sort: "price-high" }))
    expect(api.calls[0][0]).toMatchObject({ order: "-price", offset: 24 })
    expect(screen.getByRole("link", { name: "Price: high to low" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Newest" })).toHaveAttribute("href", "/deals")
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/deals?sort=price-high&page=3")
    expect(screen.getByRole("link", { name: "Previous page" })).toHaveAttribute("href", "/deals?sort=price-high")
  })

  it("lets the shopper show only what is in stock, and switch it off again", async () => {
    render(await open({ sort: "price-low", stock: "1" }))
    expect(api.calls[0][0]).toMatchObject({ inStock: true, onSale: true })
    const stock = screen.getByRole("link", { name: "In stock" })
    expect(stock).toHaveAttribute("aria-current", "page")
    expect(stock).toHaveAttribute("href", "/deals?sort=price-low")
    expect(screen.getByRole("link", { name: "Newest" })).toHaveAttribute("href", "/deals?stock=1")
  })

  it("says so plainly when nothing is on sale, with no sort or filter to pick", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open())
    expect(screen.getByText("Nothing is on sale right now.")).toBeInTheDocument()
    expect(screen.queryByRole("navigation", { name: "Sort by" })).not.toBeInTheDocument()
    expect(screen.queryByRole("navigation", { name: "Show only" })).not.toBeInTheDocument()
  })

  it("keeps the stock filter on when it leaves nothing, so the shopper can switch it off", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open({ stock: "1" }))
    expect(screen.getByRole("link", { name: "In stock" })).toHaveAttribute("href", "/deals")
  })

  it("lets a failed read of the products reach the error page", async () => {
    api.products = async () => { throw new Error("down") }
    await expect(open()).rejects.toThrow("down")
  })
})
