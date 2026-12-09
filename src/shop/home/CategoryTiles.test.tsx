// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { CategoryTiles } from "./CategoryTiles"

const tiles = [
  { id: "a", name: "Fresh Fruits", handle: "fresh-fruits", imageUrl: null },
  { id: "b", name: "Gadget", handle: "gadget", imageUrl: null },
  { id: "c", name: "Eggs", handle: "eggs", imageUrl: "http://img.test/eggs.jpg" },
]

describe("CategoryTiles", () => {
  it("shows nothing when there are no categories", () => {
    const { container } = render(<CategoryTiles categories={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("is a titled section with one link per category, to its page", () => {
    render(<CategoryTiles categories={tiles} />)
    expect(screen.getByRole("heading", { level: 2, name: "Shop by category" })).toBeInTheDocument()
    const list = screen.getByRole("list", { name: "Shop by category" })
    // named by the category only: the drawing or letter beside it is hidden from screen readers
    expect(within(list).getAllByRole("link")).toHaveLength(3)
    expect(within(list).getByRole("link", { name: "Fresh Fruits" })).toHaveAttribute("href", "/category/fresh-fruits")
    expect(within(list).getByRole("link", { name: "Gadget" })).toHaveAttribute("href", "/category/gadget")
    expect(within(list).getByRole("link", { name: "Eggs" })).toHaveAttribute("href", "/category/eggs")
  })

  it("shows a picture as decoration (the name is the link text) and loads it lazily", () => {
    render(<CategoryTiles categories={tiles} />)
    const img = document.querySelector('a[href="/category/eggs"] img')
    expect(img).toHaveAttribute("alt", "")
    expect(img).toHaveAttribute("loading", "lazy")
  })

  it("draws a matching picture for a category with none, or its first letter", () => {
    render(<CategoryTiles categories={tiles} />)
    const art = (handle: string) => document.querySelector(`a[href="/category/${handle}"] .tile-art`) as HTMLElement
    expect(art("fresh-fruits")).toHaveAttribute("data-glyph", "fruit")
    expect(art("fresh-fruits")).toHaveAttribute("aria-hidden", "true")
    expect(art("gadget")).toHaveTextContent("G")
  })
})
