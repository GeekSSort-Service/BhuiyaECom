// The money rows of an order: items, the discount (with its code, only when there is one), delivery and the total, as a
// description list (term = what, definition = how much). Amounts as the server computed them; delivery "Free" in words, or
// "Choose below" while no option is picked. Shared by the checkout summary and the order confirmation.
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { cn } from "@/shop/ui/cn"
import { deliveryPriceText } from "./delivery"
import type { SummaryTotals } from "./types"

const row = "flex items-baseline justify-between gap-4"

export function SummaryRows({ totals, className }: { totals: SummaryTotals; className?: string }) {
  const money = (minor: number) => formatMoney(minor, totals.currencyCode)
  return (
    <dl className={cn("grid gap-2 text-[0.9375rem] text-ink", className)}>
      <div className={row}>
        <dt className="text-muted">{t("checkout.summary.items", { n: totals.count })}</dt>
        <dd className="tabular-nums">{money(totals.itemsMinor)}</dd>
      </div>
      {totals.discountMinor > 0 ? (
        <div className={row}>
          <dt className="text-muted">{totals.promoCode ? t("checkout.summary.discountCode", { code: totals.promoCode }) : t("checkout.summary.discount")}</dt>
          <dd className="font-semibold text-fresh-deep tabular-nums">{money(-totals.discountMinor)}</dd>
        </div>
      ) : null}
      <div className={row}>
        <dt className="text-muted">{t("checkout.summary.delivery")}</dt>
        <dd className={cn("tabular-nums", totals.deliveryMinor === 0 && "font-semibold text-fresh-deep")}>
          {totals.deliveryMinor === null ? t("checkout.summary.deliveryLater") : deliveryPriceText(totals.deliveryMinor, totals.currencyCode)}
        </dd>
      </div>
      <div className={cn(row, "mt-1 border-t border-line pt-3")}>
        <dt className="font-bold">{t("checkout.summary.total")}</dt>
        <dd className="font-display text-xl font-extrabold tabular-nums">{money(totals.totalMinor)}</dd>
      </div>
    </dl>
  )
}
