// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { checkoutSummary } from "@/shop/testing/checkout"
import { OrderSummary } from "./OrderSummary"
import { SummaryRows } from "./SummaryRows"

describe("SummaryRows", () => {
  it("lists items, the discount with its code, delivery and the total as terms and amounts", () => {
    render(<SummaryRows totals={{ currencyCode: "usd", itemsMinor: 5000, count: 3, discountMinor: 500, promoCode: "SAVE5", deliveryMinor: 0, totalMinor: 4500 }} />)
    const terms = screen.getAllByRole("term").map((n) => n.textContent)
    const amounts = screen.getAllByRole("definition").map((n) => n.textContent)
    expect(terms).toEqual(["Items (3)", "Discount (SAVE5)", "Delivery", "Total"])
    expect(amounts).toEqual(["$50.00", "-$5.00", "Free", "$45.00"])
  })

  it("leaves out a zero discount and says when delivery is not chosen yet", () => {
    render(<SummaryRows totals={{ currencyCode: "usd", itemsMinor: 5000, count: 1, discountMinor: 0, deliveryMinor: null, totalMinor: 5000 }} />)
    expect(screen.getAllByRole("term").map((n) => n.textContent)).toEqual(["Items (1)", "Delivery", "Total"])
    expect(screen.getByText("Choose below")).toBeInTheDocument()
  })
})

describe("OrderSummary", () => {
  it("on a phone: a closed disclosure whose summary line has the item count and the total", () => {
    const { container } = render(<OrderSummary summary={checkoutSummary("usd")} />)
    const details = container.querySelector("details")!
    expect(details).not.toHaveAttribute("open")
    expect(details.querySelector("summary")).toHaveTextContent("Order summary, 3 items")
    expect(details.querySelector("summary")).toHaveTextContent("$41.50")
  })

  it("on a wide screen: an always-open panel with a heading, the lines and the rows", () => {
    render(<OrderSummary summary={checkoutSummary("usd")} />)
    const panel = screen.getByRole("region", { name: "Order summary" })
    expect(within(panel).getByRole("list", { name: "Items in your order" })).toBeInTheDocument()
    expect(within(panel).getAllByRole("listitem")).toHaveLength(2)
    expect(within(panel).getByText("Quantity 2")).toBeInTheDocument()
    expect(within(panel).getByText("Total")).toBeInTheDocument()
  })
})
