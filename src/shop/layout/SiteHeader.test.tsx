// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
// a plain function, not vi.fn: the spy keeps its own copy of a rejection and the runner reports that copy as a failure
const api = vi.hoisted(() => ({ answer: (async () => []) as () => Promise<unknown> }))
vi.mock("@/shop/catalogue/categories", () => ({ listCategories: () => api.answer() }))

import { SiteHeader } from "./SiteHeader"

describe("SiteHeader", () => {
  beforeEach(() => {
    api.answer = async () => [{ id: "a", name: "Food", handle: "food", children: [] }]
  })

  it("starts with a skip link that goes to the page title, before the repeated parts", async () => {
    render(await SiteHeader())
    const links = screen.getAllByRole("link")
    expect(links[0]).toHaveAccessibleName(/skip to content/i)
    expect(links[0]).toHaveAttribute("href", "#content")
  })

  it("has the shop name as a link home, the search, and the categories", async () => {
    render(await SiteHeader())
    expect(screen.getByRole("banner")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "BhuiyaECom" })).toHaveAttribute("href", "/")
    expect(screen.getByRole("search")).toBeInTheDocument()
    expect(screen.getByRole("navigation", { name: "Categories" })).toBeInTheDocument()
  })

  it("still shows the brand and the search when the categories cannot be read: a failing menu must not take the shop down", async () => {
    api.answer = async () => {
      throw new Error("down")
    }
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    render(await SiteHeader())
    expect(screen.getByRole("search")).toBeInTheDocument()
    expect(screen.queryByRole("navigation", { name: "Categories" })).not.toBeInTheDocument()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})
