// @vitest-environment jsdom
// The storefront home: a title and the product grid, read from the store API. A catalogue that cannot be read is an error
// (shown by error.tsx), never an empty shop.
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
// A plain recording function, not vi.fn: the spy keeps its own copy of a rejection and the runner reports that copy as a failure.
const api = vi.hoisted(() => ({
  calls: [] as unknown[][],
  answer: (async () => ({ products: [], total: 0 })) as () => Promise<unknown>,
}))
vi.mock("@/shop/catalogue/products", () => ({
  listProducts: (...args: unknown[]) => {
    api.calls.push(args)
    return api.answer()
  },
}))

import Home from "./page"

const card = (n: number) => ({
  id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null,
  currencyCode: "usd", fromPrice: false, soldOut: false, variantId: `variant_${n}`,
})

describe("storefront home", () => {
  beforeEach(() => {
    api.calls.length = 0
  })

  it("shows a page title and the products the API returned", async () => {
    api.answer = async () => ({ products: [card(1), card(2)], total: 2 })
    render(await Home())
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument()
    expect(screen.getAllByRole("article")).toHaveLength(2)
  })

  it("asks for the first page and passes the shopper's address on", async () => {
    api.answer = async () => ({ products: [], total: 0 })
    await Home()
    expect(api.calls).toEqual([[{ limit: 24, offset: 0 }, { clientIp: "203.0.113.9" }]])
  })

  it("lets a failure reach the error page instead of showing an empty shop", async () => {
    api.answer = async () => {
      throw new Error("down")
    }
    await expect(Home()).rejects.toMatchObject({ message: "down" })
  })
})
