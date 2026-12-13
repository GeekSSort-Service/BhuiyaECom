import { describe, expect, it } from "vitest"
import { barShares, emptyReviews, toReviewPage, type StoreReviewPage } from "./review"

const raw = (over: Partial<StoreReviewPage> = {}): StoreReviewPage => ({
  reviews: [
    { id: "rev_1", name: "Ana K", rating: 5, title: "Lovely", body: "Cooks well and tastes good.", images: ["http://shop/static/a.jpg"], helpful: 3, verified: true, reply: "Thank you!", created_at: "2026-12-01T03:00:00Z" },
    { id: "rev_2", name: "Joe", rating: 3, title: null, body: "It is fine for the price.", images: [], helpful: 0, verified: false, reply: null, created_at: "2026-11-20T03:00:00Z" },
  ],
  count: 12,
  summary: { average: 4.3, count: 12, histogram: { "1": 0, "2": 1, "3": 2, "4": 3, "5": 6 }, photos: 2 },
  photos: [{ url: "http://shop/static/a.jpg", review_id: "rev_1", rating: 5, name: "Ana K" }],
  ...over,
})

describe("toReviewPage", () => {
  it("keeps what the shopper reads, in the shop's own names", () => {
    const page = toReviewPage(raw())
    expect(page.summary).toEqual({ average: 4.3, count: 12, photos: 2, histogram: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 6 } })
    expect(page.total).toBe(12)
    expect(page.reviews[0]).toEqual({
      id: "rev_1", name: "Ana K", rating: 5, title: "Lovely", body: "Cooks well and tastes good.",
      images: ["http://shop/static/a.jpg"], helpful: 3, verified: true, reply: "Thank you!", createdAt: "2026-12-01T03:00:00Z",
    })
    expect(page.reviews[1]).toMatchObject({ title: null, reply: null, verified: false, images: [] })
    expect(page.photos).toEqual([{ url: "http://shop/static/a.jpg", reviewId: "rev_1", rating: 5, name: "Ana K" }])
  })

  it("is the empty page when nothing came back, so the section can say 'No reviews yet'", () => {
    expect(toReviewPage(null)).toEqual(emptyReviews)
    expect(emptyReviews.summary.count).toBe(0)
    expect(emptyReviews.reviews).toEqual([])
  })
})

describe("barShares", () => {
  it("gives each star's share of the reviews as a whole percent, five stars first", () => {
    const { summary } = toReviewPage(raw())
    expect(barShares(summary)).toEqual([
      { stars: 5, count: 6, percent: 50 },
      { stars: 4, count: 3, percent: 25 },
      { stars: 3, count: 2, percent: 17 },
      { stars: 2, count: 1, percent: 8 },
      { stars: 1, count: 0, percent: 0 },
    ])
  })

  it("is all zeros with no reviews, never a division by zero", () => {
    expect(barShares(emptyReviews.summary).every((bar) => bar.percent === 0)).toBe(true)
  })
})
