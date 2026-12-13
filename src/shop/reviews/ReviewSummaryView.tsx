// The star summary at the top of the reviews: the average large, the stars, "Based on 12 reviews", and one row per star with a
// bar. The rows are words (a list): the bars are only a drawing of the same numbers and are hidden from a screen reader.
import { t } from "@/shop/i18n/t"
import { RatingStars } from "@/shop/ui/Rating"
import { barShares, type ReviewSummary } from "./review"

export function ReviewSummaryView({ summary }: { summary: ReviewSummary }) {
  if (summary.count === 0) return null
  return (
    <div className="review-summary">
      <div className="review-average">
        <p className="review-average-number">{summary.average}</p>
        <RatingStars value={summary.average} size="md" precise starsOnly />
        <p className="review-based">{summary.count === 1 ? t("reviews.basedOn.one") : t("reviews.basedOn.many", { n: summary.count })}</p>
      </div>
      <ul className="review-bars" aria-label={t("reviews.bars")}>
        {barShares(summary).map((bar) => (
          <li key={bar.stars}>
            <span>{t("reviews.bar.label", { stars: bar.stars })}</span>
            <span aria-hidden="true" className="review-bar">
              <span style={{ inlineSize: `${bar.percent}%` }} />
            </span>
            <span>{bar.count === 1 ? t("reviews.bar.one", { percent: bar.percent }) : t("reviews.bar.many", { count: bar.count, percent: bar.percent })}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
