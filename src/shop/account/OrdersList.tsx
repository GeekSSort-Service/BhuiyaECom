// The signed-in shopper's past orders, newest first as the caller hands them: the number as the link to the order page, the day
// it was placed (in the shop's time zone, from settings), its stage and the total. Loading: placeholder rows and one "Loading"
// line for screen readers; failed: an alert with "Try again"; none yet: an empty state with a way to the shop. Server-safe
// apart from the retry button's handler.
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { formatDay } from "@/shop/order/time"
import { Alert } from "@/shop/ui/Alert"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { EmptyState } from "@/shop/ui/EmptyState"
import { Skeleton } from "@/shop/ui/Skeleton"
import { OrderStatusChip } from "./OrderStatusChip"
import type { OrdersView } from "./types"

type Props = {
  view: OrdersView
  /** The shop's time zone, from settings. */
  timeZone: string
  /** Where an order opens; /order/[id] by default. */
  orderHref?: (id: string) => string
  shopHref?: string
  onRetry?: () => void
  className?: string
}

const row = "grid gap-x-4 gap-y-1.5 rounded-xl border border-line bg-card p-4 shadow-card sm:grid-cols-[1fr_auto] sm:items-center sm:p-5"

export function OrdersList({ view, timeZone, orderHref = (id) => `/order/${encodeURIComponent(id)}`, shopHref = "/", onRetry, className }: Props) {
  if (view.kind === "loading") {
    return (
      <div aria-busy="true" className={cn("grid gap-3", className)}>
        <p role="status" className="sr-only">
          {t("account.orders.loading")}
        </p>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} aria-hidden="true" className={row}>
            <div className="grid w-1/2 gap-1">
              <Skeleton shape="line" count={2} />
            </div>
            <Skeleton shape="line" className="w-24" />
          </div>
        ))}
      </div>
    )
  }

  if (view.kind === "error") {
    return (
      <Alert
        tone="error"
        className={className}
        action={
          onRetry ? (
            <Button variant="secondary" size="sm" onClick={onRetry}>
              {t("account.orders.retry")}
            </Button>
          ) : undefined
        }
      >
        {t("account.orders.failed")}
      </Alert>
    )
  }

  if (view.orders.length === 0) {
    return (
      <EmptyState
        icon="truck"
        title={t("account.orders.empty")}
        text={t("account.orders.empty.text")}
        action={<Button href={shopHref}>{t("account.orders.empty.action")}</Button>}
        className={className}
      />
    )
  }

  return (
    <ul aria-label={t("account.orders.label")} className={cn("grid gap-3", className)}>
      {view.orders.map((order) => (
        <li key={order.id} className={row}>
          <div className="grid gap-1">
            <a
              href={orderHref(order.id)}
              className="justify-self-start rounded-sm font-display text-lg font-extrabold text-ink underline decoration-line-strong decoration-1 underline-offset-4 hover:text-brand-deep hover:decoration-2"
            >
              {t("order.numberShort", { number: order.number })}
            </a>
            <p className="text-sm text-muted">
              <time dateTime={order.placedAt}>{t("account.orders.placedOn", { day: formatDay(order.placedAt, timeZone) })}</time>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 sm:justify-end">
            <p className="flex items-center gap-1.5">
              <span className="sr-only">{t("account.orders.status")} </span>
              <OrderStatusChip status={order.status} />
            </p>
            <p className="font-bold text-ink tabular-nums">{t("account.orders.total", { total: formatMoney(order.totalMinor, order.currencyCode) })}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}
