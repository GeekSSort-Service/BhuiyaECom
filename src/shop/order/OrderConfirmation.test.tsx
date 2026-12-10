// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { orderView } from "@/shop/testing/checkout"
import { OrderConfirmation, OrderUnavailable } from "./OrderConfirmation"

const zone = "Pacific/Port_Moresby"

describe("OrderConfirmation", () => {
  it("thanks the shopper by first name as the page's heading, with the order number to copy", () => {
    render(<OrderConfirmation order={orderView()} timeZone={zone} />)
    expect(screen.getByRole("heading", { level: 1, name: "Thank you, Mere" })).toBeInTheDocument()
    expect(screen.getByText("1042")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Copy order number" })).toBeInTheDocument()
  })

  it("thanks without a name when there is none, and can be an h2 inside another page", () => {
    render(<OrderConfirmation order={orderView({ firstName: "" })} timeZone={zone} titleAs="h2" />)
    expect(screen.getByRole("heading", { level: 2, name: "Thank you for your order" })).toBeInTheDocument()
  })

  it("says what happens next, in order, with the masked number we will call and the cash to have ready", () => {
    render(<OrderConfirmation order={orderView()} timeZone={zone} />)
    const steps = within(screen.getByRole("list", { name: "What happens next" })).getAllByRole("listitem")
    expect(steps).toHaveLength(3)
    expect(steps[0]).toHaveTextContent("We call or text •••• 0042 to confirm your order.")
    expect(steps[2]).toHaveTextContent("Pay K41.50")
    expect(document.body.textContent).not.toMatch(/7\d{3} ?\d{4}/)
  })

  it("lists the items, the totals, the address, delivery and payment", () => {
    render(<OrderConfirmation order={orderView()} timeZone={zone} />)
    expect(screen.getByRole("list", { name: "Your items" })).toBeInTheDocument()
    expect(screen.getByText("Total")).toBeInTheDocument()
    expect(screen.getByText(/Lot 5, Section 12/)).toBeInTheDocument()
    expect(screen.getByText("Standard delivery")).toBeInTheDocument()
    expect(screen.getByText("Cash on delivery")).toBeInTheDocument()
  })

  it("a cancelled order says so plainly and promises nothing", () => {
    render(<OrderConfirmation order={orderView({ status: "cancelled" })} timeZone={zone} />)
    expect(screen.getByRole("heading", { level: 1, name: "Order #1042 was cancelled" })).toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "What happens next" })).not.toBeInTheDocument()
  })
})

describe("OrderUnavailable", () => {
  it("explains why the order is not shown, without saying whether it exists, and offers tracking instead", () => {
    render(<OrderUnavailable trackHref="/track" />)
    expect(screen.getByText("We cannot show this order here")).toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Track this order" })).toHaveAttribute("href", "/track")
  })
})
