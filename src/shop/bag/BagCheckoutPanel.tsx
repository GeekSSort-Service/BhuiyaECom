"use client"
// The bottom of the bag (the drawer's footer and the /cart page's side panel, the same rows and the same button in both):
// where to deliver, how far from free delivery, the money, and ONE button that names the next step (docs/checkout-flow.md):
// "Remove sold-out items" while a line has none left, "Choose delivery area" until an area is chosen (it moves the focus to
// the choice), then "Checkout · K total". The delivery fee is the one checkout charges (area.ts), and says so.
// "Checkout" is a link to /checkout (it works before the script loads, and a ctrl/cmd/middle click opens the page in a new
// tab); a plain click opens the checkout popup over the page instead, where the page has one (docs/checkout-flow.md).
import { useRef, type MouseEvent } from "react"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { areaDelivery, bagStep, soldOutLines } from "./area"
import { useBag } from "./BagProvider"
import { useBagUiIfAny } from "./BagUi"
import { useDeliveryArea } from "./DeliveryArea"
import { DeliveryAreaPicker } from "./DeliveryAreaPicker"
import { FreeDeliveryProgress } from "./FreeDeliveryProgress"
import { bagTotals } from "./totals"
import { Totals } from "./TotalsSummary"

const big = "min-h-13 text-base"

export function BagCheckoutPanel({ className }: { className?: string }) {
  const { bag, busy, remove } = useBag()
  const { area, fees, choose } = useDeliveryArea()
  const openCheckout = useBagUiIfAny()?.openCheckout ?? null
  const picker = useRef<HTMLFieldSetElement>(null)
  const delivery = areaDelivery(bag, fees, area)
  const totals = bagTotals(bag, delivery.deliveryMinor)
  const step = bagStep(bag, area)
  const toCheckout = (event: MouseEvent<HTMLAnchorElement>) => {
    if (!openCheckout || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    openCheckout()
  }
  const prices = { pom: areaDelivery(bag, fees, "pom").deliveryMinor, png: areaDelivery(bag, fees, "png").deliveryMinor }

  const next =
    step === "sold-out" ? (
      <Button full pending={busy} className={big} onClick={() => soldOutLines(bag).forEach((line) => void remove(line.lineId, line.title))}>
        {t("bag.next.soldOut")}
      </Button>
    ) : step === "area" ? (
      <Button full className={big} onClick={() => picker.current?.querySelector<HTMLInputElement>("input")?.focus()}>
        {t("bag.next.area")}
      </Button>
    ) : step === "checkout" ? (
      <Button href="/checkout" full iconEnd="chevron-right" className={big} onClick={toCheckout}>
        {t("bag.next.checkout", { total: formatMoney(totals.totalMinor, totals.currencyCode) })}
      </Button>
    ) : null

  return (
    <div className={cn("grid gap-3", className)}>
      <DeliveryAreaPicker ref={picker} value={area} onChange={choose} prices={prices} currencyCode={bag.currencyCode} />
      {delivery.freeLeftMinor === null ? null : (
        <FreeDeliveryProgress leftMinor={delivery.freeLeftMinor} freeOverMinor={delivery.freeOverMinor} currencyCode={bag.currencyCode} />
      )}
      <Totals
        totals={totals}
        deliveryLabel={area ? t("bag.area.deliveryTo", { area: t(`bag.area.${area}`) }) : undefined}
        deliveryPending={area ? undefined : t("bag.area.pending")}
      />
      {area && delivery.deliveryMinor !== null ? <p className="-mt-1 text-[0.8125rem] text-muted text-pretty">{t("bag.area.note")}</p> : null}
      {next}
    </div>
  )
}
