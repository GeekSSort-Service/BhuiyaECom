import { formatMoney } from "@/shop/money/money"
import { t } from "@/shop/i18n/t"

type Props = {
  minor: number
  currencyCode: string
  wasMinor?: number | null
  from?: boolean
  /** What the price is for, in words ("per 100 g", "each"): muted, after the price, read in the same sentence. */
  unit?: string
}

/** A price. The old price is struck out for the eye and named ("Was ...") for a screen reader, and only shown when given. */
export function Price({ minor, currencyCode, wasMinor, from, unit }: Props) {
  return (
    <p className="price">
      {from ? <span className="price-from">{t("price.from")} </span> : null}
      <span className="price-now">{formatMoney(minor, currencyCode)}</span>
      {wasMinor ? (
        <>
          {" "}
          <s aria-hidden="true">{formatMoney(wasMinor, currencyCode)}</s>
          <span className="sr-only">{t("price.was", { price: formatMoney(wasMinor, currencyCode) })}</span>
        </>
      ) : null}
      {unit ? (
        <span data-unit="" className="text-[0.8125rem] font-medium text-muted">
          {unit}
        </span>
      ) : null}
    </p>
  )
}
