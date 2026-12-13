// The "Customer reviews" section of the product page: the star summary, the reviews, and (when the page can take them) the form
// to write one and the Helpful votes. Reading needs nothing; writing and voting arrive as `actions` from the route, because they
// are Server Actions (a story or a test passes its own).
import { pngPhoneRules } from "@/shop/checkout/phone"
import { t } from "@/shop/i18n/t"
import type { HelpfulResult, ReviewInput, WriteResult } from "./actions"
import type { ReviewPage } from "./review"
import { ReviewForm } from "./ReviewForm"
import { ReviewItem } from "./ReviewItem"
import { ReviewSummaryView } from "./ReviewSummaryView"

export type ReviewActions = {
  write: (input: ReviewInput) => Promise<WriteResult>
  vote: (reviewId: string) => Promise<HelpfulResult>
}

type Props = { page: ReviewPage; productId: string; timeZone: string; shopName: string; actions?: ReviewActions }

export function ProductReviews({ page, productId, timeZone, shopName, actions }: Props) {
  return (
    <section id="product-reviews" aria-labelledby="product-reviews-title" className="product-reviews">
      <h2 id="product-reviews-title">{t("reviews.title")}</h2>
      {page.summary.count === 0 ? <p className="review-none">{t("reviews.none")}</p> : <ReviewSummaryView summary={page.summary} />}
      {actions ? <ReviewForm productId={productId} rules={pngPhoneRules} submit={actions.write} /> : null}
      {page.reviews.length > 0 ? (
        <div className="review-list">
          {page.reviews.map((review) => (
            <ReviewItem key={review.id} review={review} timeZone={timeZone} shopName={shopName} vote={actions?.vote} />
          ))}
        </div>
      ) : null}
      {page.total > page.reviews.length ? <p className="review-more">{t("reviews.showing", { shown: page.reviews.length, total: page.total })}</p> : null}
    </section>
  )
}
