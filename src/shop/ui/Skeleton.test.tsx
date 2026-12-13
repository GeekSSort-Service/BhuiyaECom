// @vitest-environment jsdom
import { render } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Skeleton } from "./Skeleton"

// A placeholder that keeps the room of what is loading. Screen readers skip it: the page says "Loading" once, elsewhere.
describe("Skeleton", () => {
  it("is hidden from screen readers", () => {
    const { container } = render(<Skeleton shape="line" />)
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true")
  })

  it("makes as many placeholders as asked, each one a direct child so a grid or list can place them", () => {
    const { container } = render(<Skeleton shape="card" count={4} />)
    const items = container.querySelectorAll(":scope > .skeleton")
    expect(items).toHaveLength(4)
    for (const item of items) expect(item).toHaveAttribute("data-shape", "card")
  })

  it("is one placeholder by default, of the shape asked for", () => {
    const { container } = render(<Skeleton shape="block" />)
    expect(container.querySelectorAll(".skeleton")).toHaveLength(1)
    expect(container.firstChild).toHaveAttribute("data-shape", "block")
  })
})
