// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { FloatingHelp } from "./FloatingHelp"

describe("FloatingHelp", () => {
  it("is one link to the help channel, named in words, and nothing when there is no channel", () => {
    const { container, rerender } = render(<FloatingHelp href={null} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<FloatingHelp href="tel:+67570000000" label="Call the shop" />)
    expect(screen.getByRole("link", { name: "Call the shop" })).toHaveAttribute("href", "tel:+67570000000")
  })

  it("opens a chat app in a new tab, and says so", () => {
    render(<FloatingHelp href="https://wa.me/67570000000" />)
    const link = screen.getByRole("link", { name: "Need help? (opens in a new tab)" })
    expect(link).toHaveAttribute("target", "_blank")
    expect(link).toHaveAttribute("rel", "noopener noreferrer")
  })

  it("is at least 44 px and sits above the phone's bottom bar", () => {
    render(<FloatingHelp href="tel:+67570000000" />)
    const link = screen.getByRole("link")
    expect(link.className).toContain("min-h-14")
    expect(link.className).toContain("bottom-(--fab-bottom)")
  })
})
