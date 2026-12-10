// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))
type Query = { limit: number; offset: number; categoryId?: string | string[]; order?: string; inStock?: boolean; onSale?: boolean }
const api = vi.hoisted(() => ({
  calls: [] as unknown[][],
  category: (async () => null) as () => Promise<unknown>,
  products: (async () => ({ products: [], total: 0 })) as (q: Query) => Promise<unknown>,
}))
vi.mock("@/shop/catalogue/categories", () => ({ findCategory: () => api.category() }))
vi.mock("@/shop/catalogue/products", () => ({ listProducts: (...a: unknown[]) => { api.calls.push(a); return api.products(a[0] as Query) } }))

import CategoryPage from "./page"

const card = (n: number) => ({ id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null, currencyCode: "usd", fromPrice: false, soldOut: false, variantId: `v${n}` })
const rice = { id: "pcat_rice", name: "Rice & Flour", handle: "rice", children: [{ id: "pcat_r2", name: "Basmati", handle: "basmati" }], parent: null, imageUrl: null }
const open = (handle = "rice", page?: string, sort?: string, more: { stock?: string; sale?: string } = {}) => CategoryPage({ params: Promise.resolve({ handle }), searchParams: Promise.resolve({ ...(page ? { page } : {}), ...(sort ? { sort } : {}), ...more }) })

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
    api.category = async () => ({ ...rice, children: [] })
    await open()
    expect(api.calls).toEqual([[{ limit: 24, offset: 0, categoryId: "pcat_rice", inStock: false, onSale: false }, { clientIp: "203.0.113.9" }]])
  })

  it("lists a department's own products and its sub-categories' products together", async () => {
    await open()
    expect((api.calls[0][0] as Query).categoryId).toEqual(["pcat_rice", "pcat_r2"])
  })

  it("lets the shopper sort by price: asks the server for that order, ticks the choice, and keeps it on the page links", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open("rice", "2", "price-low"))
    expect((api.calls[0][0] as Query).order).toBe("price")
    expect(screen.getByRole("link", { name: "Price: low to high" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Newest" })).toHaveAttribute("href", "/category/rice")
    expect(screen.getByRole("link", { name: "Price: high to low" })).toHaveAttribute("href", "/category/rice?sort=price-high")
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/category/rice?sort=price-low&page=3")
  })

  it("lets the shopper show only what is in stock or on sale: asks the server, marks the filters on, and keeps them on the sort and page links", async () => {
    api.products = async () => ({ products: [card(1)], total: 60 })
    render(await open("rice", "2", "price-low", { stock: "1" }))
    expect(api.calls[0][0]).toMatchObject({ inStock: true, onSale: false })
    expect(screen.getByRole("link", { name: "In stock" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "In stock" })).toHaveAttribute("href", "/category/rice?sort=price-low")
    expect(screen.getByRole("link", { name: "On sale" })).toHaveAttribute("href", "/category/rice?sort=price-low&stock=1&sale=1")
    expect(screen.getByRole("link", { name: "Newest" })).toHaveAttribute("href", "/category/rice?stock=1")
    expect(screen.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "/category/rice?sort=price-low&stock=1&page=3")
  })

  it("keeps the filters on when they leave nothing, so the shopper can switch them off", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open("rice", undefined, undefined, { sale: "1" }))
    expect(screen.getByRole("link", { name: "On sale" })).toHaveAttribute("href", "/category/rice")
  })

  it("has no sort choices for a category with nothing in it", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open())
    expect(screen.queryByRole("navigation", { name: "Sort by" })).not.toBeInTheDocument()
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

  it("opens with the hero: the way back and how many products the category has", async () => {
    render(await open())
    expect(within(screen.getByRole("navigation", { name: "You are here" })).getByRole("link", { name: "Rice & Flour" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByText("2 products")).toBeInTheDocument()
  })

  it("leaves the count out while a filter is on, since the number is then only part of the category", async () => {
    render(await open("rice", undefined, undefined, { stock: "1" }))
    expect(screen.queryByText("2 products")).not.toBeInTheDocument()
  })

  it("shows a sub-category inside its department: the department in the way back, the siblings as chips", async () => {
    api.category = async () => ({ ...rice.children[0], children: [], imageUrl: null, parent: { ...rice } })
    render(await open("basmati"))
    expect(within(screen.getByRole("navigation", { name: "You are here" })).getByRole("link", { name: "Rice & Flour" })).toHaveAttribute("href", "/category/rice")
    expect(within(screen.getByRole("navigation", { name: "Sub-categories" })).getByRole("link", { name: "Basmati" })).toHaveAttribute("aria-current", "page")
  })

  it("says so plainly when the category has no products", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open())
    expect(screen.getByText("No products in this category yet.")).toBeInTheDocument()
  })

  it("offers a way on from an empty category: every category, and the home page", async () => {
    api.products = async () => ({ products: [], total: 0 })
    render(await open())
    expect(screen.getByRole("link", { name: "See all categories" })).toHaveAttribute("href", "/category")
    expect(screen.getByRole("link", { name: "Back to the home page" })).toHaveAttribute("href", "/")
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
