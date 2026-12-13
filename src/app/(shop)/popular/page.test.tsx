// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
const api = vi.hoisted(() => ({ calls: [] as unknown[][], answer: (async () => []) as () => Promise<unknown> }))
vi.mock("@/shop/catalogue/popular", () => ({ listPopular: (...a: unknown[]) => { api.calls.push(a); return api.answer() } }))

import PopularPage, { metadata } from "./page"

const card = (n: number) => ({ id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null, currencyCode: "pgk", fromPrice: false, soldOut: false, variantId: `v${n}` })

describe("popular page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.answer = async () => [card(2), card(1)]
  })

  it("is called Popular, in the tab and as the one h1, and lists the ranking in the server's order", async () => {
    expect(metadata.title).toBe("Popular")
    render(await PopularPage())
    expect(screen.getByRole("heading", { level: 1, name: "Popular" })).toHaveAttribute("id", "content")
    expect(screen.getAllByRole("article").map((a) => a.textContent)).toEqual([expect.stringContaining("Product 2"), expect.stringContaining("Product 1")])
    expect(api.calls).toEqual([[{ clientIp: "203.0.113.9" }]])
  })

  it("says so plainly while the shop has no ranking yet", async () => {
    api.answer = async () => []
    render(await PopularPage())
    expect(screen.getByText("Nothing to show yet: this list fills in as orders come in.")).toBeInTheDocument()
  })

  it("lets a failed read reach the error page", async () => {
    api.answer = async () => { throw new Error("down") }
    await expect(PopularPage()).rejects.toThrow("down")
  })
})
