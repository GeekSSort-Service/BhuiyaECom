// A found order on the tracking page: whose and where (first name and town only: the tracking answer carries no phone and no
// street), the total, the courier when there is one, the progress, and the items. The heading can take the focus (the form
// moves it there after a search). Server-safe.
import type { Ref } from "react"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { ProductImage } from "@/shop/ui/ProductImage"
import { OrderStatusTimeline } from "./OrderStatusTimeline"
import type { TrackedOrder } from "./types"

type Props = { order: TrackedOrder; timeZone: string; headingRef?: Ref<HTMLHeadingElement> }

export function TrackedOrderCard({ order, timeZone, headingRef }: Props) {
  return (
    <section className="grid gap-5 rounded-xl border border-line bg-card p-5 shadow-card sm:p-6">
      <div className="grid gap-1">
        <h2 ref={headingRef} tabIndex={-1} className="rounded-sm font-display text-xl font-extrabold text-balance text-ink outline-offset-4">
          {t("track.found", { number: order.number, name: order.firstName, city: order.city })}
        </h2>
        <p className="flex flex-wrap gap-x-4 text-[0.9375rem] text-muted">
          <span className="tabular-nums">{t("track.total", { total: formatMoney(order.totalMinor, order.currencyCode) })}</span>
          {order.courier ? <span>{t("track.courier", { name: order.courier.name })}</span> : null}
          {order.courier?.trackingCode ? (
            order.courier.trackingUrl ? (
              <a href={order.courier.trackingUrl} rel="noreferrer" className="font-semibold text-brand-deep underline underline-offset-3">
                {t("track.code", { code: order.courier.trackingCode })}
              </a>
            ) : (
              <span>{t("track.code", { code: order.courier.trackingCode })}</span>
            )
          ) : null}
        </p>
      </div>
      <OrderStatusTimeline steps={order.steps} cancelled={order.cancelled} timeZone={timeZone} className="rounded-lg bg-surface p-4 sm:p-5" />
      <ul aria-label={t("order.items")} className="flex flex-wrap gap-2">
        {order.items.map((item) => (
          <li key={item.title} className="flex items-center gap-2 rounded-pill border border-line bg-card py-1 ps-1 pe-3.5 text-sm text-ink">
            <ProductImage src={item.imageUrl} alt="" size={64} className="size-8 rounded-full border border-line bg-card p-0.5" />
            <span>
              {item.title} <span className="font-bold text-muted tabular-nums">× {item.quantity}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
