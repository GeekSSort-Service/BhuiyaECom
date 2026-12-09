// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))
const api = vi.hoisted(() => ({ calls: [] as unknown[][], answer: (async () => null) as () => Promise<unknown> }))
vi.mock("@/shop/catalogue/products", () => ({ findProduct: (...a: unknown[]) => { api.calls.push(a); return api.answer() } }))

import ProductPage, { generateMetadata } from "./page"

const detail = { id: "p", handle: "rice", title: "Basmati rice", subtitle: null, description: "Long grain rice.", images: [], categories: [], currencyCode: "usd", soldOut: false, hasChoice: false, variants: [{ id: "v", title: "one", priceMinor: 100, wasMinor: null, soldOut: false, maxQuantity: 5 }] }
const params = (handle: string) => ({ params: Promise.resolve({ handle }) })

describe("product page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.answer = async () => detail
  })

  it("looks the product up by its address and passes the shopper's address on", async () => {
    render(await ProductPage(params("rice")))
    expect(api.calls).toEqual([["rice", { clientIp: "203.0.113.9" }]])
    expect(screen.getByRole("heading", { level: 1, name: "Basmati rice" })).toBeInTheDocument()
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
