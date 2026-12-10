// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
const api = vi.hoisted(() => ({ calls: [] as unknown[][], bundles: (async () => []) as () => Promise<unknown> }))
vi.mock("@/shop/bundles/bundles", () => ({ listAllBundles: (...a: unknown[]) => { api.calls.push(a); return api.bundles() } }))
vi.mock("@/shop/region/region", () => ({ getRegion: async () => ({ id: "reg_1", name: "Shop", currencyCode: "pgk" }) }))

import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import PacksPage, { metadata } from "./page"

const pack = (id: string, title: string, available = true) => ({
  id, title, badge: null, available, originalMinor: 1000, totalMinor: 900, savingMinor: 100, savingPercent: 10,
  parts: [{ productId: "prod_1", variantId: "v1", quantity: 1, title: "Rice 5kg", variantTitle: "", handle: "rice", imageUrl: null, unitMinor: 1000, bundleUnitMinor: 900, inStock: true }],
})
const inBag = (ui: React.ReactNode) => <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>{ui}</BagProviders>

describe("value packs page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.bundles = async () => [pack("bnd_1", "Weekend pack"), pack("bnd_2", "Breakfast pack", false)]
  })

  it("is called Value packs, in the tab and as the one h1, and lists every pack under its own h2", async () => {
    expect(metadata.title).toBe("Value packs")
    render(inBag(await PacksPage()))
    expect(screen.getByRole("heading", { level: 1, name: "Value packs" })).toHaveAttribute("id", "content")
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Weekend pack", "Breakfast pack"])
    expect(api.calls).toEqual([[{ clientIp: "203.0.113.9" }]])
  })

  it("lets the shopper put a whole pack in the bag, and says when one cannot be had", async () => {
    render(inBag(await PacksPage()))
    const [first, second] = screen.getAllByRole("article")
    expect(within(first).getByRole("button", { name: "Add bundle to bag" })).toBeEnabled()
    expect(within(second).getByRole("button", { name: /out of stock/i })).toBeDisabled()
    expect(screen.queryByText("This item")).not.toBeInTheDocument()
  })

  it("says so plainly when no pack is on offer", async () => {
    api.bundles = async () => []
    render(inBag(await PacksPage()))
    expect(screen.getByText("No value packs on offer right now.")).toBeInTheDocument()
  })

  it("lets a failed read reach the error page", async () => {
    api.bundles = async () => { throw new Error("down") }
    await expect(PacksPage()).rejects.toThrow("down")
  })
})
