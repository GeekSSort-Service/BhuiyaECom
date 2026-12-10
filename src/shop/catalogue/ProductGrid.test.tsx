// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ProductGrid } from "./ProductGrid"
import type { CardData } from "./card"

const card = (n: number): CardData => ({
  id: `prod_${n}`, handle: `p-${n}`, title: `Product ${n}`, imageUrl: `http://img.test/${n}.jpg`, priceMinor: 1000 * n, wasMinor: null,
  currencyCode: "usd", fromPrice: false, soldOut: false, variantId: `variant_${n}`,
})

describe("ProductGrid", () => {
  it("is a named list with one item per product, in the server's order", () => {
    render(<ProductGrid products={[card(1), card(2), card(3)]} label="All products" />)
    const list = screen.getByRole("list", { name: "All products" })
    expect(Array.from(list.querySelectorAll("h3")).map((h) => h.textContent)).toEqual(["Product 1", "Product 2", "Product 3"])
  })

  it("gives high priority to the first two pictures only (more would dilute it)", () => {
    render(<ProductGrid products={[card(1), card(2), card(3), card(4)]} label="x" />)
    const high = screen.getAllByRole("img").filter((i) => i.getAttribute("fetchpriority") === "high")
    expect(high.map((i) => i.getAttribute("alt"))).toEqual(["Product 1", "Product 2"])
  })

  it("says what it is told when there is nothing to show (a search says it found nothing)", () => {
    render(<ProductGrid products={[]} label="x" emptyText="Nothing matched rice" />)
    expect(screen.getByText("Nothing matched rice")).toBeInTheDocument()
  })

  it("says so when there is nothing to show", () => {
    render(<ProductGrid products={[]} label="x" />)
    expect(screen.queryByRole("list")).not.toBeInTheDocument()
    expect(screen.getByText(/no products/i)).toBeInTheDocument()
  })
})
