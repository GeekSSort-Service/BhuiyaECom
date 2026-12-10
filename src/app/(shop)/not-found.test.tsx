// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import NotFound from "./not-found"

// Shown when a shop page calls notFound() (an unknown product, for example). An address that matches no page at all still gets
// Next's own 404 until `global-not-found` is stable (this app has two root layouts, shop and admin).
describe("the shop's 'not found' page", () => {
  it("has the one page title and a way back to the shop", () => {
    render(<NotFound />)
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Back to the shop" })).toHaveAttribute("href", "/")
  })
})
