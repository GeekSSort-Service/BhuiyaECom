// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/server", () => ({ connection: vi.fn(async () => {}) }))
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers({ "x-forwarded-for": "203.0.113.9" })) }))
const api = vi.hoisted(() => ({ list: (async () => []) as () => Promise<unknown[]> }))
vi.mock("@/shop/catalogue/categories", () => ({ listCategories: () => api.list() }))

import CategoriesPage from "./page"

describe("all categories page", () => {
  beforeEach(() => {
    api.list = async () => [
      { id: "a", name: "Rice & grains", handle: "rice", children: [{ id: "b", name: "Basmati", handle: "basmati" }] },
      { id: "c", name: "Dairy", handle: "dairy", children: [] },
    ]
  })

  it("has one h1 and a link to every category, each with its sub-categories under it", async () => {
    render(await CategoriesPage())
    expect(screen.getByRole("heading", { level: 1, name: "All categories" })).toHaveAttribute("id", "content")
    expect(screen.getByRole("link", { name: "Rice & grains" })).toHaveAttribute("href", "/category/rice")
    expect(screen.getByRole("link", { name: "Dairy" })).toHaveAttribute("href", "/category/dairy")
    const rice = screen.getByRole("link", { name: "Rice & grains" }).closest("li")!
    expect(within(rice).getByRole("link", { name: "Basmati" })).toHaveAttribute("href", "/category/basmati")
  })

  it("says so when the shop has no categories yet", async () => {
    api.list = async () => []
    render(await CategoriesPage())
    expect(screen.getByText("No categories yet.")).toBeInTheDocument()
  })
})
