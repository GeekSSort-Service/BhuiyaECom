"use client"
// How the order comes. Several options: radio cards (RadioGroup) with the price at the end of each, "Free" in words, the note
// under it. One option: a statement with a truck, not a choice of one; its id still goes with the form, hidden. The caller may
// hold the pick (value + onChange) to update the summary's delivery row. Slots arrive with M6 (DeliverySlotPicker).
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import { RadioGroup } from "@/shop/ui/RadioGroup"
import { deliveryPriceText } from "./delivery"
import type { DeliveryOption } from "./types"

type Props = {
  options: DeliveryOption[]
  currencyCode: string
  /** The form name (default "deliveryOptionId"). */
  name?: string
  value?: string
  defaultValue?: string
  onChange?: (id: string) => void
  error?: string
  className?: string
}

// the price as a pill right after the name (a card's text column is only as wide as its words, so "at the end" would not
// line up across cards); free is green words, never K0.00
const priced = (label: string, price: string, free: boolean) => (
  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
    <span>{label}</span>{" "}
    <span className={cn("rounded-pill px-2.5 py-0.5 text-sm font-extrabold tabular-nums forced-colors:border", free ? "bg-fresh-tint text-fresh-deep" : "bg-surface text-ink")}>
      {price}
    </span>
  </span>
)

export function DeliveryOptionPicker({ options, currencyCode, name = "deliveryOptionId", value, defaultValue, onChange, error, className }: Props) {
  const [only] = options
  if (!only) return null
  if (options.length === 1) {
    return (
      <div className={cn("flex items-start gap-3.5 rounded-lg border border-line bg-card p-4 text-ink shadow-card", className)}>
        <input type="hidden" name={name} value={only.id} />
        <span className="grid size-11 shrink-0 place-items-center rounded-full bg-brand-tint text-brand-deep forced-colors:border">
          <Icon name="truck" size={24} />
        </span>
        <span className="grid min-w-0 flex-1 gap-0.5 self-center">
          <span className="font-bold leading-snug">{priced(only.label, deliveryPriceText(only.priceMinor, currencyCode), only.priceMinor === 0)}</span>
          {only.note ? <span className="text-[0.9375rem] leading-snug text-muted">{only.note}</span> : null}
        </span>
      </div>
    )
  }
  return (
    <RadioGroup
      legend={t("checkout.delivery.legend")}
      name={name}
      value={value}
      defaultValue={value === undefined ? defaultValue : undefined}
      onChange={onChange}
      error={error}
      options={options.map((o) => ({ value: o.id, label: priced(o.label, deliveryPriceText(o.priceMinor, currencyCode), o.priceMinor === 0), hint: o.note }))}
      className={className}
    />
  )
}
