// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { TrustStrip, trustItems } from "./TrustStrip"

describe("TrustStrip", () => {
  it("shows nothing when it has no items", () => {
    const { container } = render(<TrustStrip items={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it("is a named list of the shop's four promises, each with a title and a line", () => {
    render(<TrustStrip items={trustItems()} />)
    const list = screen.getByRole("list", { name: "Why shop with us" })
    const items = within(list).getAllByRole("listitem")
    expect(items).toHaveLength(4)
    expect(items[2]).toHaveTextContent("Pay when it arrives")
    expect(items[2]).toHaveTextContent("Cash on delivery")
  })

  it("keeps the icons out of what a screen reader says", () => {
    render(<TrustStrip items={trustItems()} />)
    for (const svg of document.querySelectorAll("svg")) expect(svg).toHaveAttribute("aria-hidden", "true")
  })
})
