// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { FilterChips } from "./FilterChips"

const hrefFor = (next: { inStock: boolean; onSale: boolean }) => `/category/rice?stock=${next.inStock ? 1 : 0}&sale=${next.onSale ? 1 : 0}`

describe("FilterChips", () => {
  it("is a named group of two links; each one goes to the list with that filter switched, and the ones on are marked", () => {
    render(<FilterChips value={{ inStock: true, onSale: false }} hrefFor={hrefFor} />)
    expect(screen.getByRole("navigation", { name: "Show only" })).toBeInTheDocument()
    const stock = screen.getByRole("link", { name: "In stock" })
    expect(stock).toHaveAttribute("aria-current", "page")
    expect(stock).toHaveAttribute("href", "/category/rice?stock=0&sale=0") // switching it off
    const sale = screen.getByRole("link", { name: "On sale" })
    expect(sale).not.toHaveAttribute("aria-current")
    expect(sale).toHaveAttribute("href", "/category/rice?stock=1&sale=1") // switching it on keeps the other
  })
})
