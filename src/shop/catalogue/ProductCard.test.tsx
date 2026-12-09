// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ProductCard } from "./ProductCard"
import type { CardData } from "./card"

const card = (over: Partial<CardData> = {}): CardData => ({
  id: "prod_1", handle: "rice-1kg", title: "Rice 1kg", imageUrl: "http://img.test/rice.jpg", priceMinor: 12500, wasMinor: null,
  currencyCode: "usd", fromPrice: false, soldOut: false, variantId: "variant_a", ...over,
})

// A card is an <article>; its title is the link to the product page; the picture and price follow (the `card` guide).
describe("ProductCard", () => {
  it("is an article whose heading is a link to the product page", () => {
    render(<ProductCard product={card()} />)
    const article = screen.getByRole("article")
    const link = within(article).getByRole("link", { name: "Rice 1kg" })
    expect(link).toHaveAttribute("href", "/product/rice-1kg")
    expect(within(article).getByRole("heading", { level: 3 })).toContainElement(link)
  })

  it("shows the price in the region's currency", () => {
    render(<ProductCard product={card()} />)
    expect(screen.getByText("$125.00")).toBeInTheDocument()
  })

  it("shows the old price, struck out and named for a screen reader, only when there is one", () => {
    const { rerender } = render(<ProductCard product={card()} />)
    expect(screen.queryByText(/was/i)).not.toBeInTheDocument()
    rerender(<ProductCard product={card({ priceMinor: 9000, wasMinor: 12500 })} />)
    expect(screen.getByText("$125.00").closest("s")).not.toBeNull()
    expect(screen.getByText(/was \$125\.00/i)).toBeInTheDocument()
  })

  it("says 'From' when the variants have different prices", () => {
    render(<ProductCard product={card({ fromPrice: true })} />)
    expect(screen.getByText(/from/i)).toBeInTheDocument()
  })

  it("says 'Sold out' in words, not only by colour", () => {
    render(<ProductCard product={card({ soldOut: true })} />)
    expect(screen.getByText("Sold out")).toBeInTheDocument()
  })

  it("keeps room for the picture so the page does not jump: a size, lazy loading, and a text for the picture", () => {
    render(<ProductCard product={card()} />)
    const img = screen.getByRole("img", { name: "Rice 1kg" })
    expect(img).toHaveAttribute("width")
    expect(img).toHaveAttribute("height")
    expect(img).toHaveAttribute("loading", "lazy")
    expect(img).not.toHaveAttribute("fetchpriority")
  })

  it("loads the first pictures at once, with high priority and never lazy, when asked", () => {
    render(<ProductCard product={card()} priority />)
    const img = screen.getByRole("img", { name: "Rice 1kg" })
    expect(img).toHaveAttribute("fetchpriority", "high")
    expect(img).not.toHaveAttribute("loading", "lazy")
  })

  it("shows an empty frame, hidden from screen readers, when the product has no picture", () => {
    render(<ProductCard product={card({ imageUrl: null })} />)
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(document.querySelector(".media")).toHaveAttribute("aria-hidden", "true")
  })
})
