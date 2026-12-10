// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { emptyReviews, toReviewPage, type StoreReviewPage } from "./review"
import { ProductReviews } from "./ProductReviews"

const store: StoreReviewPage = {
  reviews: [
    { id: "rev_1", name: "Ana K", rating: 5, title: "Lovely", body: "Cooks well.", images: [], helpful: 3, verified: true, reply: null, created_at: "2026-12-01T03:00:00Z" },
    { id: "rev_2", name: "Joe", rating: 3, title: null, body: "It is fine for the price.", images: [], helpful: 0, verified: false, reply: null, created_at: "2026-11-20T03:00:00Z" },
  ],
  count: 12,
  summary: { average: 4.3, count: 12, histogram: { "1": 0, "2": 1, "3": 2, "4": 3, "5": 6 }, photos: 0 },
  photos: [],
}
const actions = { write: vi.fn(), vote: vi.fn() }
const base = { productId: "prod_1", timeZone: "Pacific/Port_Moresby", shopName: "Bhuiya" }

describe("ProductReviews", () => {
  it("is the 'Customer reviews' section: the summary, then the reviews", () => {
    render(<ProductReviews {...base} page={toReviewPage(store)} />)
    const section = screen.getByRole("heading", { level: 2, name: "Customer reviews" }).closest("section") as HTMLElement
    expect(section).toHaveAttribute("id", "product-reviews")
    expect(within(section).getByText("Based on 12 reviews")).toBeInTheDocument()
    expect(within(section).getAllByRole("article")).toHaveLength(2)
  })

  it("says how many of all the reviews are listed when there are more than the page shows", () => {
    render(<ProductReviews {...base} page={toReviewPage(store)} />)
    expect(screen.getByText("Showing 2 of 12 reviews")).toBeInTheDocument()
  })

  it("does not say it when every review is listed", () => {
    render(<ProductReviews {...base} page={toReviewPage({ ...store, count: 2 })} />)
    expect(screen.queryByText(/showing/i)).not.toBeInTheDocument()
  })

  it("invites the first review when there are none", () => {
    render(<ProductReviews {...base} page={emptyReviews} actions={actions} />)
    expect(screen.getByText("No reviews yet. Be the first to say what you think.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Write a review" })).toBeInTheDocument()
    expect(screen.queryByRole("list", { name: "Reviews by stars" })).not.toBeInTheDocument()
  })

  it("offers to write a review and to vote only when the page can take them", () => {
    const { rerender } = render(<ProductReviews {...base} page={toReviewPage(store)} />)
    expect(screen.queryByRole("button", { name: "Write a review" })).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /^Helpful/ })).not.toBeInTheDocument()
    rerender(<ProductReviews {...base} page={toReviewPage(store)} actions={actions} />)
    expect(screen.getByRole("button", { name: "Write a review" })).toBeInTheDocument()
    expect(screen.getAllByRole("button", { name: /^Helpful/ })).toHaveLength(2)
  })
})
