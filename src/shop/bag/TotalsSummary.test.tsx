// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { Totals } from "./TotalsSummary"
import type { TotalsView } from "./totals"

const totals = (over: Partial<TotalsView> = {}): TotalsView => ({
  itemsMinor: 2500, discountMinor: 0, deliveryMinor: null, totalMinor: 2500, currencyCode: "usd", count: 3, ...over,
})
/** The value next to a term in the summary list. */
const valueOf = (term: string) => screen.getByText(term, { selector: "dt" }).nextElementSibling

describe("Totals", () => {
  it("is a list of terms and amounts: items, delivery and the total", () => {
    render(<Totals totals={totals()} />)
    expect(valueOf("Items (3)")).toHaveTextContent("$25.00")
    expect(valueOf("Delivery")).toHaveTextContent("Calculated at checkout")
    expect(valueOf("Total so far")).toHaveTextContent("$25.00")
  })

  it("says the total plainly once delivery is known, and 'Free' for free delivery", () => {
    const { rerender } = render(<Totals totals={totals({ deliveryMinor: 500, totalMinor: 3000 })} />)
    expect(valueOf("Delivery")).toHaveTextContent("$5.00")
    expect(valueOf("Total")).toHaveTextContent("$30.00")
    rerender(<Totals totals={totals({ deliveryMinor: 0 })} />)
    expect(valueOf("Delivery")).toHaveTextContent("Free")
  })

  it("shows a discount as money off, with the promo code, only when there is one", () => {
    const { rerender } = render(<Totals totals={totals()} />)
    expect(screen.queryByText(/discount/i)).not.toBeInTheDocument()
    rerender(<Totals totals={totals({ discountMinor: 300, totalMinor: 2200, promoCode: "SAVE3" })} />)
    expect(valueOf("Discount (SAVE3)")).toHaveTextContent("−$3.00")
  })

  it("says what the shopper saves against the regular prices, only when it is something", () => {
    const { rerender } = render(<Totals totals={totals({ savedMinor: 0 })} />)
    expect(screen.queryByText(/you save/i)).not.toBeInTheDocument()
    rerender(<Totals totals={totals({ savedMinor: 450 })} />)
    expect(screen.getByText("You save $4.50")).toBeInTheDocument()
  })
})
