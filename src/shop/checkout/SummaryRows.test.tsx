// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { SummaryRows } from "./SummaryRows"

const totals = { currencyCode: "usd", itemsMinor: 5800, count: 4, discountMinor: 0, deliveryMinor: 750, totalMinor: 6550 }

describe("SummaryRows", () => {
  it("says what the shopper saves against the regular prices, only when it is something", () => {
    const { rerender } = render(<SummaryRows totals={{ ...totals, savedMinor: 0 }} />)
    expect(screen.queryByText(/you save/i)).not.toBeInTheDocument()
    rerender(<SummaryRows totals={{ ...totals, savedMinor: 450 }} />)
    expect(screen.getByText("You save $4.50")).toBeInTheDocument()
  })
})
