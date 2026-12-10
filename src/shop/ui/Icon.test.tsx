// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Icon, iconNames } from "./Icon"

// Icons are decoration: the word next to them, or the button's label, carries the meaning.
describe("Icon", () => {
  it("is hidden from screen readers and never takes keyboard focus", () => {
    const { container } = render(<Icon name="bag" />)
    const svg = container.querySelector("svg")
    expect(svg).toHaveAttribute("aria-hidden", "true")
    expect(svg).toHaveAttribute("focusable", "false")
  })

  it("draws something for every name in the set", () => {
    for (const name of iconNames) {
      const { container, unmount } = render(<Icon name={name} />)
      expect(container.querySelector("svg path, svg circle"), name).not.toBeNull()
      unmount()
    }
  })

  it("is 20 px unless a size is given, and follows the text colour", () => {
    const { container, rerender } = render(<Icon name="plus" />)
    expect(container.querySelector("svg")).toHaveAttribute("width", "20")
    expect(container.querySelector("svg")).toHaveAttribute("stroke", "currentColor")
    rerender(<Icon name="plus" size={16} />)
    expect(container.querySelector("svg")).toHaveAttribute("width", "16")
  })
})
