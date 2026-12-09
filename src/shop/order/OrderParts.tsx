// Pieces of the confirmation page: what happens next (numbered, with drawn marks), and the delivery details card. Kept apart
// from OrderConfirmation.tsx so each file stays short. Server-safe.
import { useId, type ReactNode } from "react"
import { Mark, type MarkName } from "@/shop/checkout/marks"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { cn } from "@/shop/ui/cn"
import type { AddressView, OrderView } from "./types"

export const panel = "rounded-xl border border-line bg-card p-5 shadow-card sm:p-6 print:border-ink/30 print:shadow-none"
export const panelTitle = "font-display text-lg font-extrabold text-ink"

export function NextSteps({ order }: { order: OrderView }) {
  const id = useId()
  const total = formatMoney(order.totals.totalMinor, order.totals.currencyCode)
  const steps: [MarkName, string][] = [
    ["phone", order.phoneMasked ? t("order.next.call", { phone: order.phoneMasked }) : t("order.next.callAnon")],
    ["box", t("order.next.pack")],
    ["cash", t("order.next.deliver", { total })],
  ]
  return (
    <section aria-labelledby={id} className={cn(panel, "bg-brand-tint/60 border-brand-tint-strong")}>
      <h2 id={id} className={panelTitle}>
        {t("order.next")}
      </h2>
      <ol aria-labelledby={id} className="mt-4 grid gap-4 @container sm:grid-cols-3">
        {steps.map(([mark, words], i) => (
          <li key={mark} className="flex items-start gap-3 sm:flex-col">
            <span aria-hidden="true" className="relative grid size-11 shrink-0 place-items-center rounded-full bg-card text-brand-deep shadow-card forced-colors:border">
              <Mark name={mark} size={22} />
              <span className="absolute -end-1 -top-1 grid size-5 place-items-center rounded-full bg-brand text-xs font-bold text-ink">{i + 1}</span>
            </span>
            <span className="pt-2.5 text-[0.9375rem] leading-snug text-ink sm:pt-0">{words}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}

const addressLines = (a: AddressView) => [a.fullName, a.address1, a.area, a.city, a.province].filter((line) => line.trim() !== "")

function Detail({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <dt className="text-sm font-bold text-muted">{title}</dt>
      <dd className="text-[0.9375rem] leading-relaxed text-ink">{children}</dd>
    </div>
  )
}

export function DeliveryDetails({ order }: { order: OrderView }) {
  return (
    <dl className={cn(panel, "grid content-start gap-5")}>
      <Detail title={t("order.deliverTo")}>
        <span className="flex gap-2">
          <Mark name="pin" size={18} className="mt-1 text-brand-deep" />
          <span>
            {addressLines(order.address).map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
            {order.address.note ? <span className="mt-1 block text-muted">{order.address.note}</span> : null}
          </span>
        </span>
      </Detail>
      <Detail title={t("order.deliveryMethod")}>{order.deliveryLabel}</Detail>
      <Detail title={t("order.payment")}>
        <span className="font-semibold">{order.payment.label}</span>
      </Detail>
    </dl>
  )
}
