// The page after placing an order (/order/[id]) as one component: a calm success header ("Thank you, Mere", the order number
// with a copy button, when it was placed, print), what happens next, then the items with their totals beside the delivery
// details. Cancelled: the same facts under a plain "was cancelled" header, with no promises. OrderUnavailable is the answer
// when this browser may not see the order (no access cookie): it never says whether the order exists. Print: buttons and
// shadows drop out (print: utilities); the page hides its own header and footer. Server component with two client islands.
import { useId, type ReactNode } from "react"
import { SummaryRows } from "@/shop/checkout/SummaryRows"
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { EmptyState } from "@/shop/ui/EmptyState"
import { Icon } from "@/shop/ui/Icon"
import { CopyButton, PrintButton } from "./OrderActions"
import { OrderLines } from "./OrderLines"
import { DeliveryDetails, NextSteps, panel, panelTitle } from "./OrderParts"
import { formatWhen } from "./time"
import type { OrderView } from "./types"

type Props = {
  order: OrderView
  /** The shop's time zone, from settings. */
  timeZone: string
  /** h1 on its own page (default); h2 when shown inside another page. */
  titleAs?: "h1" | "h2"
  shopHref?: string
  trackHref?: string
  className?: string
}

function Header({ order, timeZone, title, cancelled }: { order: OrderView; timeZone: string; title: ReactNode; cancelled: boolean }) {
  return (
    <header className={cn(panel, "flex flex-col gap-4 sm:flex-row sm:items-start")}>
      <span
        aria-hidden="true"
        className={cn("grid size-14 shrink-0 place-items-center rounded-full forced-colors:border", cancelled ? "bg-sale-soft text-sale" : "bg-fresh text-white ring-6 ring-fresh-tint")}
      >
        <Icon name={cancelled ? "close" : "check"} size={30} />
      </span>
      <div className="grid min-w-0 flex-1 gap-1.5">
        {title}
        <p className="text-[0.9375rem] text-pretty text-muted">{cancelled ? t("order.cancelled.text") : t("order.placed")}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          <p className="flex items-baseline gap-2">
            <span className="text-sm font-bold text-muted">{t("order.number")}</span>
            <span className="font-display text-2xl font-extrabold text-ink tabular-nums">{order.number}</span>
          </p>
          <CopyButton text={order.number} />
        </div>
        <p className="text-sm text-muted">
          {t("order.placedAt", { when: "" })}
          <time dateTime={order.placedAt}>{formatWhen(order.placedAt, timeZone)}</time>
        </p>
      </div>
      <PrintButton />
    </header>
  )
}

export function OrderConfirmation({ order, timeZone, titleAs: Title = "h1", shopHref = "/", trackHref = "/track", className }: Props) {
  const itemsId = useId()
  const cancelled = order.status === "cancelled"
  const words = cancelled ? t("order.cancelled.title", { number: order.number }) : order.firstName ? t("order.thanks", { name: order.firstName }) : t("order.thanks.anon")
  const title = <Title className="font-display text-[clamp(1.5rem,1.2rem+1.2vw,2rem)] font-extrabold leading-tight text-balance text-ink">{words}</Title>
  return (
    <div className={cn("grid gap-5", className)}>
      <Header order={order} timeZone={timeZone} title={title} cancelled={cancelled} />
      {cancelled ? null : <NextSteps order={order} />}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className={panel} aria-labelledby={itemsId}>
          <h2 id={itemsId} className={cn(panelTitle, "mb-4")}>{t("order.items")}</h2>
          <OrderLines lines={order.lines} currencyCode={order.totals.currencyCode} label={t("order.items")} />
          <SummaryRows totals={order.totals} className="mt-5 border-t border-line pt-4" />
        </section>
        <DeliveryDetails order={order} />
      </div>
      <div className="flex flex-wrap gap-3 print:hidden">
        <Button href={shopHref}>{t("order.continue")}</Button>
        {cancelled ? null : (
          <Button href={trackHref} variant="secondary">
            {t("order.track")}
          </Button>
        )}
      </div>
    </div>
  )
}

export function OrderUnavailable({ trackHref = "/track", className }: { trackHref?: string; className?: string }) {
  return (
    <EmptyState
      icon="info"
      title={t("order.noAccess.title")}
      text={t("order.noAccess.text")}
      action={<Button href={trackHref}>{t("order.track")}</Button>}
      className={className}
    />
  )
}
