// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
const api = vi.hoisted(() => ({ calls: [] as unknown[][], answer: (async () => ({ products: [], total: 0 })) as () => Promise<unknown> }))
vi.mock("@/shop/catalogue/products", () => ({
  listProducts: (...args: unknown[]) => {
    api.calls.push(args)
    return api.answer()
  },
}))

import SearchPage, { metadata } from "./page"

const card = (n: number) => ({ id: `prod_${n}`, handle: `p-${n}`, title: `Rice ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null, currencyCode: "usd", fromPrice: false, soldOut: false, variantId: `v${n}` })
const search = (q?: string | string[], more: { sort?: string; page?: string; stock?: string; sale?: string } = {}) => SearchPage({ searchParams: Promise.resolve({ ...(q === undefined ? {} : { q }), ...more }) })

describe("search page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.answer = async () => ({ products: [], total: 0 })
  })

  it("is kept out of search engines (endless, thin pages)", () => {
    expect(metadata.robots).toMatchObject({ index: false })
  })

  it("asks for what was searched, passes the shopper's address on, and shows the results with a count", async () => {
    api.answer = async () => ({ products: [card(1), card(2)], total: 2 })
    render(await search("rice"))
    expect(api.calls).toEqual([[{ limit: 24, offset: 0, q: "rice", inStock: false, onSale: false }, { clientIp: "203.0.113.9" }]])
    expect(screen.getByRole("heading", { level: 1, name: /rice/i })).toBeInTheDocument()
    expect(screen.getAllByRole("article")).toHaveLength(2)
    expect(screen.getByText("2 products found")).toBeInTheDocument()
  })

  it("lets the shopper sort the results and page through them, keeping the words and the order on every link", async () => {
    api.answer = async () => ({ products: [card(1)], total: 60 })
    render(await search("rice & dal", { sort: "price-high", page: "2" }))
    expect(api.calls[0][0]).toEqual({ limit: 24, offset: 24, q: "rice & dal", order: "-price", inStock: false, onSale: false })
    expect(screen.getByRole("link", { name: "Price: high to low" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Newest" })).toHaveAttribute("href", "/search?q=rice%20%26%20dal")
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/search?q=rice%20%26%20dal&sort=price-high&page=3")
  })

  it("lets the shopper show only what is in stock or on sale, and keeps the words on every link", async () => {
    api.answer = async () => ({ products: [card(1)], total: 2 })
    render(await search("rice", { sale: "1" }))
    expect(api.calls[0][0]).toMatchObject({ q: "rice", inStock: false, onSale: true })
    expect(screen.getByRole("link", { name: "On sale" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "In stock" })).toHaveAttribute("href", "/search?q=rice&stock=1&sale=1")
  })

  it("has no sort choices when nothing was found", async () => {
    render(await search("zzz"))
    expect(screen.queryByRole("navigation", { name: "Sort by" })).not.toBeInTheDocument()
  })

  it("trims the words, keeps the first when several are sent, and cuts very long ones", async () => {
    await search("  rice  ")
    await search(["dal", "oil"])
    await search("x".repeat(500))
    expect(api.calls.map((c) => (c[0] as { q: string }).q)).toEqual(["rice", "dal", "x".repeat(100)])
  })

  it("says so plainly when nothing matched", async () => {
    render(await search("zzz"))
    expect(screen.getByText(/no products found for/i)).toBeInTheDocument()
  })

  it("asks for words when there are none, without calling the API", async () => {
    render(await search(""))
    expect(api.calls).toHaveLength(0)
    expect(screen.getByRole("heading", { level: 1, name: "Search" })).toBeInTheDocument()
  })

  it("lets a failed read reach the error page", async () => {
    api.answer = async () => {
      throw new Error("down")
    }
    await expect(search("rice")).rejects.toMatchObject({ message: "down" })
  })
})
