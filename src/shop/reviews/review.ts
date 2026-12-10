// The reviews of one product as the store API sends them (`GET /store/reviews`), in the shop's own shape. Pure: the fetch is in
// reviews.ts (server only), so these can be tested and used by client components.

export type StoreReview = {
  id: string
  name: string
  rating: number
  title: string | null
  body: string
  images: string[]
  helpful: number
  verified: boolean
  reply: string | null
  created_at: string
}

export type StoreReviewPage = {
  reviews: StoreReview[]
  count: number
  summary: { average: number; count: number; histogram: Record<"1" | "2" | "3" | "4" | "5", number>; photos: number }
  photos: Array<{ url: string; review_id: string; rating: number; name: string }>
}

export type Review = {
  id: string
  name: string
  rating: number
  title: string | null
  body: string
  images: string[]
  helpful: number
  /** Written by someone who bought it. */
  verified: boolean
  /** The shop's public answer. */
  reply: string | null
  createdAt: string
}

export type Stars = 1 | 2 | 3 | 4 | 5

export type ReviewSummary = {
  /** One decimal at most (4.3); 0 when there are no reviews. */
  average: number
  count: number
  /** How many reviews have a picture. */
  photos: number
  histogram: Record<Stars, number>
}

export type ReviewPage = {
  reviews: Review[]
  /** All published reviews (the list may hold only the first few). */
  total: number
  summary: ReviewSummary
  photos: Array<{ url: string; reviewId: string; rating: number; name: string }>
}

export const emptyReviews: ReviewPage = {
  reviews: [],
  total: 0,
  summary: { average: 0, count: 0, photos: 0, histogram: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
  photos: [],
}

export function toReviewPage(raw: StoreReviewPage | null | undefined): ReviewPage {
  if (!raw) return emptyReviews
  const h = raw.summary.histogram
  return {
    reviews: raw.reviews.map((r) => ({
      id: r.id, name: r.name, rating: r.rating, title: r.title, body: r.body, images: r.images,
      helpful: r.helpful, verified: r.verified, reply: r.reply, createdAt: r.created_at,
    })),
    total: raw.count,
    summary: { average: raw.summary.average, count: raw.summary.count, photos: raw.summary.photos, histogram: { 1: h["1"], 2: h["2"], 3: h["3"], 4: h["4"], 5: h["5"] } },
    photos: raw.photos.map((p) => ({ url: p.url, reviewId: p.review_id, rating: p.rating, name: p.name })),
  }
}

/** One bar of the star breakdown: five stars first, each as a whole percent of all reviews. */
export function barShares(summary: ReviewSummary): Array<{ stars: Stars; count: number; percent: number }> {
  return ([5, 4, 3, 2, 1] as const).map((stars) => ({
    stars,
    count: summary.histogram[stars],
    percent: summary.count > 0 ? Math.round((summary.histogram[stars] / summary.count) * 100) : 0,
  }))
}
