// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { StockNotice } from "./StockNotice"

describe("StockNotice", () => {
  it("says the stock in words, each with its own drawn mark", () => {
    const { container } = render(
      <>
        <StockNotice state="in" />
        <StockNotice state="low" left={3} />
        <StockNotice state="out" />
      </>,
    )
    expect(screen.getByText("In stock")).toBeInTheDocument()
    expect(screen.getByText("Only 3 left")).toBeInTheDocument()
    expect(screen.getByText("Sold out")).toBeInTheDocument()
    const marks = container.querySelectorAll(".stock svg")
    expect(marks).toHaveLength(3)
    for (const svg of marks) expect(svg).toHaveAttribute("aria-hidden", "true")
  })

  it("is inline text, so it fits in a paragraph, a list item or a price row", () => {
    const { container } = render(<StockNotice state="out" />)
    expect(container.firstElementChild?.tagName.toLowerCase()).toBe("span")
    expect(container.firstElementChild).toHaveAttribute("data-state", "out")
  })
})
