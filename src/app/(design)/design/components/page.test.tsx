// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND") }, usePathname: () => "/design/components" }))

import GalleryPage, { metadata } from "./page"
import { gallerySections } from "@/shop/gallery/sections"

describe("component gallery page", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("does not exist in production: it is a tool for people who build the shop", () => {
    vi.stubEnv("NODE_ENV", "production")
    expect(() => GalleryPage()).toThrow("NEXT_NOT_FOUND")
  })

  it("is kept out of search engines", () => {
    expect(metadata.robots).toMatchObject({ index: false })
  })

  it("has one h1, a list of links to the sections, and every section with its own heading", () => {
    vi.stubEnv("NODE_ENV", "development")
    render(GalleryPage())
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1)
    const nav = screen.getByRole("navigation", { name: "Sections" })
    expect(nav.querySelectorAll("a")).toHaveLength(gallerySections.length)
    for (const s of gallerySections) {
      expect(screen.getByRole("heading", { level: 2, name: s.title })).toBeInTheDocument()
      expect(nav.querySelector(`a[href="#${s.id}"]`)).not.toBeNull()
    }
  })
})
