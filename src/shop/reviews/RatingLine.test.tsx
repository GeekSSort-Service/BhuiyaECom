// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { emptyReviews } from "./review"
import { RatingLine } from "./RatingLine"

describe("RatingLine", () => {
  it("shows the stars and the count under the product's name, as a link down to the reviews", () => {
    render(<RatingLine summary={{ ...emptyReviews.summary, average: 4.3, count: 12 }} />)
    const link = screen.getByRole("link", { name: /4.3 out of 5 from 12 reviews/ })
    expect(link).toHaveAttribute("href", "#product-reviews")
  })

  it("is not drawn when there are no reviews: an empty row of stars under every new product only looks unloved", () => {
    const { container } = render(<RatingLine summary={emptyReviews.summary} />)
    expect(container).toBeEmptyDOMElement()
  })
})
