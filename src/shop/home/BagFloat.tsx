import { t } from "@/shop/i18n/t"

type Props = {
  count: number
  /** The bag total, already formatted (formatMoney). */
  totalText: string
  /** Where it goes (the bag drawer or page, later); without it the widget only shows. */
  href?: string
}

/**
 * The bag tab at the right edge of a wide screen (CSS hides it below 64rem; phones get the bottom bar, design doc). Not a live
 * region: the header bag announces changes, so they are not read twice. An empty bag shows nothing.
 */
export function BagFloat({ count, totalText, href }: Props) {
  if (count <= 0) return null
  const body = (
    <>
      <span className="bag-float-top">
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 8.5h14l-1.2 10.6a2 2 0 0 1-2 1.9H8.2a2 2 0 0 1-2-1.9ZM9 8.5V7a3 3 0 0 1 6 0v1.5" />
        </svg>
        <span>{count === 1 ? t("bag.one") : t("bag.many", { n: count })}</span>
      </span>
      <span className="bag-float-total">{totalText}</span>
    </>
  )
  return href ? (
    <a className="bag-float" href={href}>
      <span className="sr-only">{t("bag.view")}, </span>
      {body}
    </a>
  ) : (
    <div className="bag-float">{body}</div>
  )
}
