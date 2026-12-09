// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { AddToBag } from "./AddToBag"

// The look of each state, without a bag (AddToBagButton.test covers the behaviour with one).
describe("AddToBag", () => {
  it("is a real button that says 'Add to bag' and names the product for a screen reader", () => {
    render(<AddToBag state="add" title="Rice" />)
    const button = screen.getByRole("button", { name: "Add to bag: Rice" })
    expect(button).toHaveAttribute("type", "button")
    expect(button).not.toHaveAttribute("aria-busy")
  })

  it("is busy while adding, keeping its name", () => {
    render(<AddToBag state="adding" title="Rice" />)
    expect(screen.getByRole("button", { name: "Add to bag: Rice" })).toHaveAttribute("aria-busy", "true")
  })

  it("is the quantity stepper once the item is in the bag, where the minus at 1 removes it", () => {
    render(<AddToBag state="in-bag" title="Rice" quantity={1} max={9} />)
    expect(screen.getByRole("textbox", { name: "Quantity of Rice" })).toHaveValue("1")
    expect(screen.getByRole("button", { name: "Remove Rice from your bag" })).toBeInTheDocument()
  })

  it("says 'Sold out' in words on a button that cannot be pressed", () => {
    render(<AddToBag state="sold-out" title="Rice" />)
    expect(screen.getByRole("button", { name: /sold out/i })).toBeDisabled()
  })

  it("is a link to the product page when the shopper has to choose an option first", () => {
    render(<AddToBag state="choose" title="Rice" href="/product/rice" />)
    expect(screen.getByRole("link", { name: "Choose options: Rice" })).toHaveAttribute("href", "/product/rice")
  })

  it("shows a refusal in words with an icon beside the control", () => {
    render(<AddToBag state="add" title="Rice" error="Sorry, an item in your bag is out of stock." />)
    expect(screen.getByText("Sorry, an item in your bag is out of stock.").closest("p")?.querySelector("svg")).not.toBeNull()
  })
})
