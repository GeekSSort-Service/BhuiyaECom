// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { BrandRail } from "./BrandRail"

const brands = [
  { name: "Sample Mills", imageUrl: "/logo-mills.png", href: "/brand/mills" },
  { name: "Sample Dairy", imageUrl: null, href: "/brand/dairy" },
]

describe("BrandRail", () => {
  it("shows nothing without brands", () => {
    const { container } = render(<BrandRail id="b" brands={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("is a section titled Shop by brand, with the brands as a list of links named by the brand", () => {
    render(<BrandRail id="b" brands={brands} />)
    expect(screen.getByRole("heading", { level: 2, name: "Shop by brand" })).toBeInTheDocument()
    const list = screen.getByRole("list", { name: "Shop by brand" })
    const links = within(list).getAllByRole("link")
    expect(links.map((a) => [a.getAttribute("href"), a.textContent || a.querySelector("img")?.alt])).toEqual([
      ["/brand/mills", "Sample Mills"],
      ["/brand/dairy", "Sample Dairy"],
    ])
  })

  it("shows the logo (its alt is the brand name) or, with no logo, the name in words", () => {
    render(<BrandRail id="b" brands={brands} />)
    expect(screen.getByRole("link", { name: "Sample Mills" }).querySelector("img")).toHaveAttribute("loading", "lazy")
    expect(screen.getByRole("link", { name: "Sample Dairy" }).querySelector("img")).toBeNull()
  })

  it("takes another title and a See all link", () => {
    render(<BrandRail id="b" title="Our brands" brands={brands} seeAllHref="/brands" />)
    expect(screen.getByRole("link", { name: "See all Our brands" })).toHaveAttribute("href", "/brands")
  })
})
