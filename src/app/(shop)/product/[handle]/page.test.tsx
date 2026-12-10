// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))
const api = vi.hoisted(() => ({ calls: [] as unknown[][], answer: (async () => null) as () => Promise<unknown> }))
vi.mock("@/shop/catalogue/products", () => ({ findProduct: (...a: unknown[]) => { api.calls.push(a); return api.answer() }, listProducts: async () => ({ products: [], total: 0 }) }))
const reviews = vi.hoisted(() => ({ calls: [] as unknown[][], answer: (async () => null) as () => Promise<unknown> }))
vi.mock("@/shop/reviews/reviews", () => ({ listReviews: (...a: unknown[]) => { reviews.calls.push(a); return reviews.answer() } }))
const bundles = vi.hoisted(() => ({ calls: [] as unknown[][], answer: [] as unknown[] }))
vi.mock("@/shop/bundles/bundles", () => ({ listBundles: async (...a: unknown[]) => { bundles.calls.push(a); return bundles.answer } }))
vi.mock("@/shop/reviews/actions", () => ({ writeReviewAction: vi.fn(), helpfulAction: vi.fn() }))

import { readPageDetails } from "@/shop/catalogue/pageDetails"
import ProductPage, { generateMetadata } from "./page"

const detail = { sku: null, about: readPageDetails(undefined), id: "p", handle: "rice", title: "Basmati rice", subtitle: null, description: "Long grain rice.", images: [], categories: [], currencyCode: "usd", soldOut: false, hasChoice: false, variants: [{ id: "v", title: "one", priceMinor: 100, wasMinor: null, soldOut: false, maxQuantity: 5 }] }
const params = (handle: string) => ({ params: Promise.resolve({ handle }) })

describe("product page", () => {
  beforeEach(() => {
    api.calls.length = 0
    reviews.calls.length = 0
    bundles.calls.length = 0
    bundles.answer = []
    api.answer = async () => detail
    reviews.answer = async () => null
  })

  it("looks the product up by its address and passes the shopper's address on", async () => {
    render(await ProductPage(params("rice")))
    expect(api.calls).toEqual([["rice", { clientIp: "203.0.113.9" }]])
    expect(screen.getByRole("heading", { level: 1, name: "Basmati rice" })).toBeInTheDocument()
  })

  it("tells search engines about the product: its price and stock, its rating when it has reviews, and where it sits in the shop", async () => {
    vi.stubEnv("SITE_URL", "https://shop.example/")
    reviews.answer = async () => ({ reviews: [], total: 12, photos: [], summary: { average: 4.3, count: 12, photos: 0, histogram: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } } })
    const { container } = render(await ProductPage(params("rice")))
    const data = [...container.querySelectorAll("script[type='application/ld+json']")].map((s) => JSON.parse(s.textContent!))
    expect(data.map((d) => d["@type"])).toEqual(["Product", "BreadcrumbList"])
    expect(data[0]).toMatchObject({ name: "Basmati rice", url: "https://shop.example/product/rice", offers: { priceCurrency: "USD" }, aggregateRating: { reviewCount: 12 } })
    vi.unstubAllEnvs()
  })

  it("reads the product's reviews with the shopper's address, and shows them with the form to write one", async () => {
    reviews.answer = async () => ({
      reviews: [], total: 0, photos: [],
      summary: { average: 0, count: 0, photos: 0, histogram: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
    })
    render(await ProductPage(params("rice")))
    expect(reviews.calls).toEqual([["p", { clientIp: "203.0.113.9" }]])
    expect(screen.getByRole("button", { name: "Write a review" })).toBeInTheDocument()
  })

  it("asks for the bundles that hold the product and shows them", async () => {
    bundles.answer = [{ id: "bnd_1", title: "Weekend pack", badge: null, parts: [], originalMinor: 200, totalMinor: 150, savingMinor: 50, savingPercent: 25, available: true }]
    render(await ProductPage(params("rice")))
    expect(bundles.calls).toEqual([["p", { clientIp: "203.0.113.9" }]])
    expect(screen.getByRole("heading", { level: 2, name: "Frequently bought together" })).toBeInTheDocument()
  })

  it("still opens the product when its reviews cannot be read, without a reviews section", async () => {
    render(await ProductPage(params("rice")))
    expect(screen.queryByRole("heading", { name: "Customer reviews" })).not.toBeInTheDocument()
  })

  it("decodes a handle that came through the address bar", async () => {
    await ProductPage(params("fresh%20milk"))
    expect(api.calls[0][0]).toBe("fresh milk")
  })

  it("is the shop's 404 for a product that does not exist", async () => {
    api.answer = async () => null
    await expect(ProductPage(params("nope"))).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("lets a failed read reach the error page", async () => {
    api.answer = async () => { throw new Error("down") }
    await expect(ProductPage(params("rice"))).rejects.toThrow("down")
  })

  it("names the tab after the product, and describes it from its words", async () => {
    expect(await generateMetadata(params("rice"))).toMatchObject({ title: "Basmati rice", description: "Long grain rice." })
  })

  it("gives a plain title when the product does not exist (the page itself shows the 404)", async () => {
    api.answer = async () => null
    expect(await generateMetadata(params("nope"))).toMatchObject({ title: "Page not found" })
  })
})
