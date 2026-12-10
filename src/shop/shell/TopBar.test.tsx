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

  it("shows the delivery control and a phone link only when they are given", () => {
    const { rerender } = render(<TopBar />)
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.queryByRole("link", { name: /Call/ })).toBeNull()
    rerender(<TopBar delivery={<button type="button">Sample area</button>} phone={{ label: "7000 0000", href: "tel:+67570000000" }} />)
    expect(screen.getByRole("button", { name: "Sample area" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Call 7000 0000" })).toHaveAttribute("href", "tel:+67570000000")
  })

  it("on a phone shows only the delivery control (the header and bottom bar carry the links there)", () => {
    const { rerender } = render(<TopBar />)
    expect(screen.getByRole("region").className).toMatch(/(^|\s)hidden(\s|$)/)
    rerender(<TopBar delivery={<button type="button">Sample area</button>} />)
    expect(screen.getByRole("region").className).not.toMatch(/(^|\s)hidden(\s|$)/)
    expect(screen.getByRole("list").className).toMatch(/(^|\s)hidden(\s|$)/)
    expect(screen.getByRole("list").className).toContain("md:flex")
  })
})
