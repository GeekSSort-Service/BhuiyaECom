// The money summary of a bag or order (drawer, bag page, checkout, order). Server-safe, props only: every amount comes from the
// server (RULES 3.2). A <dl>: each term is read with its amount. Money off is a word and a minus sign in leaf green (good news,
// never colour alone); delivery not known yet says so in words. File name: "totals.ts" (the helper) would clash with
// "Totals.tsx" on a case-insensitive disk.
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import type { TotalsView } from "./totals"

type Props = {
  totals: TotalsView
  /** The delivery row's name ("Delivery to Port Moresby"); "Delivery" when left out. */
  deliveryLabel?: string
  /** What the delivery row says while it is not known ("Choose your area"); "Calculated at checkout" when left out. */
  deliveryPending?: string
  className?: string
}

const row = "flex items-baseline justify-between gap-4 py-1"

export function Totals({ totals, deliveryLabel, deliveryPending, className }: Props) {
  const money = (minor: number) => formatMoney(minor, totals.currencyCode)
  const { deliveryMinor, discountMinor, savedMinor = 0 } = totals
  return (
    <div className={cn("grid gap-3", className)}>
      <dl className="grid text-[0.9375rem] tabular-nums">
        <div className={row}>
          <dt className="text-muted">{t("totals.items", { n: totals.count ?? 0 })}</dt>
          <dd className="font-semibold">{money(totals.itemsMinor)}</dd>
        </div>
        {discountMinor > 0 ? (
          <div className={row}>
            <dt className="text-muted">{totals.promoCode ? t("totals.discountCode", { code: totals.promoCode }) : t("totals.discount")}</dt>
            <dd className="font-semibold text-fresh-deep">−{money(discountMinor)}</dd>
          </div>
        ) : null}
        <div className={row}>
          <dt className="text-muted">{deliveryLabel ?? t("totals.delivery")}</dt>
          <dd className={cn("text-end", deliveryMinor === null ? "text-sm text-muted" : "font-semibold")}>
            {deliveryMinor === null ? (deliveryPending ?? t("totals.deliveryLater")) : deliveryMinor === 0 ? t("totals.free") : money(deliveryMinor)}
          </dd>
        </div>
        <div className={cn(row, "mt-2 border-t border-line pt-3")}>
          <dt className="font-bold">{deliveryMinor === null ? t("totals.totalSoFar") : t("totals.total")}</dt>
          <dd className="font-display text-xl font-extrabold tracking-tight">{money(totals.totalMinor)}</dd>
        </div>
      </dl>
      {savedMinor > 0 ? (
        <p className="inline-flex items-center gap-1.5 justify-self-start rounded-pill bg-fresh-tint px-3 py-1 text-sm font-bold text-fresh-deep forced-colors:border">
          <Icon name="leaf" size={16} />
          {t("totals.saved", { amount: money(savedMinor) })}
        </p>
      ) : null}
    </div>
  )
}
