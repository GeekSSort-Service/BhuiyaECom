import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import { toReviewPage, type ReviewPage, type StoreReviewPage } from "./review"

/** The most reviews the page lists; the summary always counts all of them. */
export const PAGE_REVIEWS = 6

/**
 * A product's published reviews, the most helpful first, with its star summary. Reviews are a nice-to-have: when they cannot be
 * read the product page still works, so this gives null (the page leaves the section out) and logs, it never throws.
 */
export async function listReviews(productId: string, call: StoreCall = {}): Promise<ReviewPage | null> {
  try {
    const raw = await storeGet<StoreReviewPage>(`/store/reviews?product_id=${encodeURIComponent(productId)}&sort=helpful&limit=${PAGE_REVIEWS}`, call)
    return toReviewPage(raw)
  } catch (error) {
    console.error("shop: reviews could not be read", error)
    return null
  }
}
