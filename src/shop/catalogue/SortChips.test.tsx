// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { SortChips } from "./SortChips"

const hrefFor = (key: string) => (key === "newest" ? "/category/rice" : `/category/rice?sort=${key}`)

describe("SortChips", () => {
  it("is a named group of links, one per order, with the current one marked and ticked", () => {
    render(<SortChips current="price-low" hrefFor={hrefFor} />)
    const nav = screen.getByRole("navigation", { name: "Sort by" })
    expect(nav).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Newest" })).toHaveAttribute("href", "/category/rice")
    expect(screen.getByRole("link", { name: "Price: low to high" })).toHaveAttribute("aria-current", "page")
    expect(screen.getByRole("link", { name: "Price: high to low" })).toHaveAttribute("href", "/category/rice?sort=price-high")
    expect(screen.getByRole("link", { name: "Newest" })).not.toHaveAttribute("aria-current")
  })
})
