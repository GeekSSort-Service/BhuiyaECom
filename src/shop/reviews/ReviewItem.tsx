// One review: who wrote it and when, the stars, the headline and words, the customer's pictures, the shop's reply and (when the
// page can take votes) the Helpful button. Server-safe; only HelpfulButton is a client island.
import { useId } from "react"
import { formatDay } from "@/shop/order/time"
import { t } from "@/shop/i18n/t"
import { RatingStars } from "@/shop/ui/Rating"
import type { HelpfulResult } from "./actions"
import { HelpfulButton } from "./HelpfulButton"
import type { Review } from "./review"

type Props = {
  review: Review
  timeZone: string
  shopName: string
  /** Takes a vote for this review; leave out where voting is not possible (then the count is only words). */
  vote?: (reviewId: string) => Promise<HelpfulResult>
}

export function ReviewItem({ review, timeZone, shopName, vote }: Props) {
  const titleId = useId()
  return (
    <article {...(review.title ? { "aria-labelledby": titleId } : { "aria-label": t("reviews.by", { name: review.name }) })} className="review">
      <header className="review-head">
        <RatingStars value={review.rating} starsOnly />
        <span className="review-who">
          <strong>{review.name}</strong>
          {review.verified ? <span className="review-verified">{t("reviews.verified")}</span> : null}
        </span>
        <time dateTime={review.createdAt}>{formatDay(review.createdAt, timeZone)}</time>
      </header>
      {review.title ? (
        <h3 id={titleId} className="review-title">
          {review.title}
        </h3>
      ) : null}
      <p className="review-body">{review.body}</p>
      {review.images.length > 0 ? (
        <ul className="review-photos">
          {review.images.map((url, i) => (
            <li key={url}>
              <a href={url} aria-label={t("reviews.photo", { n: i + 1, total: review.images.length, name: review.name })}>
                {/* eslint-disable-next-line @next/next/no-img-element -- the shop's own uploads, already sized small */}
                <img src={url} alt="" loading="lazy" width={72} height={72} />
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {review.reply ? (
        <div className="review-reply">
          <strong>{t("reviews.reply", { shop: shopName })}</strong>
          <p>{review.reply}</p>
        </div>
      ) : null}
      {vote ? <HelpfulButton reviewId={review.id} count={review.helpful} vote={vote} /> : review.helpful > 0 ? <p className="review-plain">{t("reviews.helpful.plain", { n: review.helpful })}</p> : null}
    </article>
  )
}
