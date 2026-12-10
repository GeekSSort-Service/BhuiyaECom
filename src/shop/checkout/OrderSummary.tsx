// What is being bought, beside (or above) the checkout form. On a phone it starts closed, a native <details> whose summary
// line already gives the item count and the total (the shopper can check the sum without opening it); from 64rem it is an
// always-open panel with a heading, sticky beside the form (the page sets the stickiness). The two are separate boxes shown
// by width (CSS), because a <details> cannot be forced open by width in every browser yet (::details-content is new).
// `folded`: only the closed <details>, at every width (the checkout popup, which is narrow on any screen).
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { OrderLines } from "@/shop/order/OrderLines"
import { cn } from "@/shop/ui/cn"
import { Disclosure } from "@/shop/ui/Disclosure"
import { useId } from "react"
import { SummaryRows } from "./SummaryRows"
import type { CheckoutSummary } from "./types"

type Props = { summary: CheckoutSummary; folded?: boolean; className?: string }

function Body({ summary }: { summary: CheckoutSummary }) {
  return (
    <div className="grid gap-5">
      <OrderLines lines={summary.lines} currencyCode={summary.totals.currencyCode} label={t("checkout.summary.lines")} />
      <SummaryRows totals={summary.totals} className="border-t border-line pt-4" />
    </div>
  )
}

export function OrderSummary({ summary, folded, className }: Props) {
  const headingId = useId()
  const { totals } = summary
  const count = totals.count === 1 ? t("bag.one") : t("bag.many", { n: totals.count })
  return (
    <div className={className}>
      <Disclosure
        className={folded ? undefined : "lg:hidden"}
        summary={
          <span className="flex items-baseline justify-between gap-3">
            <span>{t("checkout.summary.toggle", { count })}</span>
            <span className="font-display text-lg font-extrabold tabular-nums">{formatMoney(totals.totalMinor, totals.currencyCode)}</span>
          </span>
        }
      >
        <Body summary={summary} />
      </Disclosure>
      {folded ? null : (
        <section aria-labelledby={headingId} className={cn("hidden rounded-xl border border-line bg-card p-6 shadow-card lg:block")}>
          <h2 id={headingId} className="mb-5 font-display text-xl font-extrabold text-ink">
            {t("checkout.summary")}
          </h2>
          <Body summary={summary} />
        </section>
      )}
    </div>
  )
}
