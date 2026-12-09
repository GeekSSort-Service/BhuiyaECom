// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { BagFloat } from "./BagFloat"

describe("BagFloat", () => {
  it("shows nothing while the bag is empty", () => {
    const { container } = render(<BagFloat count={0} totalText="K 0.00" />)
    expect(container).toBeEmptyDOMElement()
  })

  it("shows the number of items and the total", () => {
    render(<BagFloat count={3} totalText="K 58.20" />)
    expect(screen.getByText("3 items")).toBeInTheDocument()
    expect(screen.getByText("K 58.20")).toBeInTheDocument()
  })

  it("says '1 item', not '1 items'", () => {
    render(<BagFloat count={1} totalText="K 4.00" />)
    expect(screen.getByText("1 item")).toBeInTheDocument()
  })

  it("is a link to the bag, named as one, when it has somewhere to go", () => {
    render(<BagFloat count={2} totalText="K 9.00" href="/bag" />)
    expect(screen.getByRole("link", { name: /view bag.*2 items.*K 9\.00/i })).toHaveAttribute("href", "/bag")
  })
})
