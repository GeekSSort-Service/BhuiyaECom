// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND") } }))
const api = vi.hoisted(() => ({ calls: [] as unknown[][], answer: (async () => null) as () => Promise<unknown> }))
vi.mock("@/shop/pages/pages", () => ({ findPage: (...a: unknown[]) => { api.calls.push(a); return api.answer() } }))

import OwnerPage, { generateMetadata } from "./page"

const about = { slug: "about", title: "About us", updatedAt: null, html: "<h2>Who we are</h2><p>Sample words.</p>" }
const params = (slug: string) => ({ params: Promise.resolve({ slug }) })

describe("owner page", () => {
  beforeEach(() => {
    api.calls.length = 0
    api.answer = async () => about
  })

  it("looks the page up by its slug with the shopper's address, and shows it", async () => {
    render(await OwnerPage(params("about")))
    expect(api.calls).toEqual([["about", { clientIp: "203.0.113.9" }]])
    expect(screen.getByRole("heading", { level: 1, name: "About us" })).toBeInTheDocument()
    expect(screen.getByText("Sample words.")).toBeInTheDocument()
  })

  it("is the shop's 404 when there is no such page", async () => {
    api.answer = async () => null
    await expect(OwnerPage(params("nope"))).rejects.toThrow("NEXT_NOT_FOUND")
  })

  it("is the 404 for an address that cannot be decoded, without asking the API", async () => {
    await expect(OwnerPage(params("%E0%A4%A"))).rejects.toThrow("NEXT_NOT_FOUND")
    expect(api.calls).toEqual([])
  })

  it("lets a failed read reach the error page", async () => {
    api.answer = async () => { throw new Error("down") }
    await expect(OwnerPage(params("about"))).rejects.toThrow("down")
  })

  it("names the tab after the page, or plainly when there is none", async () => {
    expect(await generateMetadata(params("about"))).toMatchObject({ title: "About us" })
    api.answer = async () => null
    expect(await generateMetadata(params("nope"))).toMatchObject({ title: "Page not found" })
  })
})
