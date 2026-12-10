// The stars and the count right under the product's name, as a link down to the reviews (what shoppers look for first). Not drawn
// for a product nobody has reviewed: a row of empty stars under every new product only looks unloved.
import { RatingStars } from "@/shop/ui/Rating"
import type { ReviewSummary } from "./review"

export function RatingLine({ summary }: { summary: ReviewSummary }) {
  if (summary.count === 0) return null
  return (
    <a href="#product-reviews" className="rating-line">
      <RatingStars value={summary.average} count={summary.count} precise />
    </a>
  )
}
