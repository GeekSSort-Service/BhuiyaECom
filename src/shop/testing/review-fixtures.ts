// Sample reviews for stories and tests, in the shop's own shape (see src/shop/reviews/review.ts).
import { sampleImage } from "@/shop/testing/fixtures"
import type { Review, ReviewPage } from "@/shop/reviews/review"

export function review(n = 1, over: Partial<Review> = {}): Review {
  return {
    id: `rev_${n}`, name: "Ana Kila", rating: 5, title: "Lovely rice", body: "Cooks well and every grain stays separate. The bag lasted us nearly three weeks.",
    images: [], helpful: 3, verified: false, reply: null, createdAt: "2026-12-01T03:00:00Z",
    ...over,
  }
}

export const reviewPage = (over: Partial<ReviewPage> = {}): ReviewPage => ({
  reviews: [
    review(1, { verified: true }),
    review(2, { name: "Peter Gari", rating: 3, title: null, body: "It is fine for the price. I would like a bigger bag with a better seal.", helpful: 0, reply: "Thank you, Peter. We are looking at a resealable bag for the next delivery.", createdAt: "2026-11-20T03:00:00Z" }),
    review(3, { name: "Mary Vagi", rating: 4, title: "Our family favourite", body: "We buy this every fortnight now.", images: [sampleImage("Photo 1", "#E8D2A6", 160), sampleImage("Photo 2", "#FFD97A", 160)], helpful: 8, createdAt: "2026-11-02T03:00:00Z" }),
  ],
  total: 12,
  summary: { average: 4.3, count: 12, photos: 2, histogram: { 1: 0, 2: 1, 3: 2, 4: 3, 5: 6 } },
  photos: [],
  ...over,
})
