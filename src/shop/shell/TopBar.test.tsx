// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { TopBar } from "./TopBar"

describe("TopBar", () => {
  it("is a labelled strip with the Track order and Help links", () => {
    render(<TopBar />)
    const bar = screen.getByRole("region", { name: "Shop information" })
    expect(within(bar).getByRole("link", { name: "Track order" })).toHaveAttribute("href", "/track")
    expect(within(bar).getByRole("link", { name: "Help" })).toHaveAttribute("href", "/contact")
  })

  it("shows the delivery area and a phone link only when they are given", () => {
    const { rerender } = render(<TopBar />)
    expect(screen.queryByText(/Delivering to/)).toBeNull()
    expect(screen.queryByRole("link", { name: /Call/ })).toBeNull()
    rerender(<TopBar deliveryArea="Sample area" phone={{ label: "7000 0000", href: "tel:+67570000000" }} />)
    expect(screen.getByText(/Delivering to/).textContent).toBe("Delivering to Sample area")
    expect(screen.getByRole("link", { name: "Call 7000 0000" })).toHaveAttribute("href", "tel:+67570000000")
  })

  it("is hidden on a phone (the header and bottom bar carry these there)", () => {
    render(<TopBar />)
    expect(screen.getByRole("region").className).toMatch(/(^|\s)hidden(\s|$)/)
    expect(screen.getByRole("region").className).toContain("md:block")
  })
})
