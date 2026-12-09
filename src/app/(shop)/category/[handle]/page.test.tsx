// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))
type Query = { limit: number; offset: number; categoryId?: string }
const api = vi.hoisted(() => ({
  calls: [] as unknown[][],
  category: (async () => null) as () => Promise<unknown>,
  products: (async () => ({ products: [], total: 0 })) as (q: Query) => Promise<unknown>,
}))
vi.mock("@/shop/catalogue/categories", () => ({ findCategory: () => api.category() }))
vi.mock("@/shop/catalogue/products", () => ({ listProducts: (...a: unknown[]) => { api.calls.push(a); return api.products(a[0] as Query) } }))

import CategoryPage from "./page"

const card = (n: number) => ({ id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null, currencyCode: "usd", fromPrice: false, soldOut: false, variantId: `v${n}` })
const rice = { id: "pcat_rice", name: "Rice & Flour", handle: "rice", children: [{ id: "pcat_r2", name: "Basmati", handle: "basmati" }] }
const open = (handle = "rice", page?: string) => CategoryPage({ params: Promise.resolve({ handle }), searchParams: Promise.resolve(page ? { page } : {}) })

describe("category page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.category = async () => rice
    api.products = async () => ({ products: [card(1), card(2)], total: 2 })
  })

  it("shows the category's name as the one h1 and its products", async () => {
    render(await open())
    expect(screen.getByRole("heading", { level: 1, name: "Rice & Flour" })).toHaveAttribute("id", "content")
    expect(screen.getAllByRole("article")).toHaveLength(2)
  })

  it("asks for the first 24 products of that category and passes the shopper's address on", async () => {
    await open()
    expect(api.calls).toEqual([[{ limit: 24, offset: 0, categoryId: "pcat_rice" }, { clientIp: "203.0.113.9" }]])
  })

  it("moves the offset by a page for ?page=3", async () => {
    await open("rice", "3")
    expect((api.calls[0][0] as Query).offset).toBe(48)
  })

  it("links to the other pages when there are more than fit on one", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open("rice", "2"))
    expect(screen.getByText("Page 2 of 3")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/category/rice?page=3")
    expect(screen.getByRole("link", { name: "Previous page" })).toHaveAttribute("href", "/category/rice")
  })

  it("links to the sub-categories", async () => {
    render(await open())
    const sub = screen.getByRole("navigation", { name: "Sub-categories" })
    expect(within(sub).getByRole("link", { name: "Basmati" })).toHaveAttribute("href", "/category/basmati")
  })

  it("says so plainly when the category has no products", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open())
    expect(screen.getByText("No products in this category yet.")).toBeInTheDocument()
  })

  it("is the shop's 404 for a category that does not exist", async () => {
    api.category = async () => null
    await expect(open("nope")).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("lets a failed read of the products reach the error page", async () => {
    api.products = async () => { throw new Error("down") }
    await expect(open()).rejects.toThrow("down")
  })
})
