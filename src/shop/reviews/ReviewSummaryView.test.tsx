// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { emptyReviews } from "./review"
import { ReviewSummaryView } from "./ReviewSummaryView"

const summary = { average: 4.3, count: 12, photos: 2, histogram: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 6 } as const }

describe("ReviewSummaryView", () => {
  it("shows the average large, the stars, and how many reviews it comes from", () => {
    render(<ReviewSummaryView summary={summary} />)
    expect(screen.getByText("4.3")).toBeInTheDocument() // printed once, large
    expect(screen.getByText("Based on 12 reviews")).toBeInTheDocument()
    expect(screen.getByText("4.3 out of 5")).toBeInTheDocument() // drawn in halves, but said as it is
  })

  it("says 'Based on 1 review' for one", () => {
    render(<ReviewSummaryView summary={{ ...summary, count: 1, histogram: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 } }} />)
    expect(screen.getByText("Based on 1 review")).toBeInTheDocument()
  })

  it("lists each star's count and share, five stars first, as words (the bars are only a drawing)", () => {
    render(<ReviewSummaryView summary={summary} />)
    const rows = within(screen.getByRole("list", { name: "Reviews by stars" })).getAllByRole("listitem")
    expect(rows.map((r) => r.textContent)).toEqual([
      "5 star6 reviews (50%)",
      "4 star3 reviews (25%)",
      "3 star2 reviews (17%)",
      "2 star1 review (8%)",
      "1 star0 reviews (0%)",
    ])
  })

  it("draws nothing for a product with no reviews", () => {
    const { container } = render(<ReviewSummaryView summary={emptyReviews.summary} />)
    expect(container).toBeEmptyDOMElement()
  })
})
