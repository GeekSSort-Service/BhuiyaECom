// Where the bag goes: Port Moresby or the rest of the country, two native radios in a fieldset (arrow keys move and pick), each
// with the fee checkout charges for this bag there. Props only: the panel holds the choice. Compact on purpose: it sits in the
// drawer's footer, which has to leave room for the lines. A ref on the fieldset lets "Choose delivery area" move the focus here.
import { useId, type Ref } from "react"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { cn } from "@/shop/ui/cn"
import type { DeliveryArea } from "./area"

const AREAS: DeliveryArea[] = ["pom", "png"]

const pill =
  "relative flex min-h-12 cursor-pointer items-center gap-2.5 rounded-md border border-line-strong bg-card px-3 py-1.5 text-ink " +
  "transition-[background-color,border-color] duration-120 hover:border-brand-deep has-checked:border-brand-deep has-checked:bg-brand-tint " +
  "has-checked:ring-1 has-checked:ring-inset has-checked:ring-brand-deep has-focus-visible:outline-3 has-focus-visible:outline-offset-2 " +
  "has-focus-visible:outline-brand-deep forced-colors:has-checked:border-[Highlight]"

const dot =
  "size-4.5 shrink-0 cursor-pointer appearance-none rounded-full border-2 border-line-strong bg-card checked:border-brand-deep " +
  "checked:bg-brand-deep checked:inset-ring-3 checked:inset-ring-card focus-visible:outline-none forced-colors:appearance-auto"

type Props = {
  value: DeliveryArea | null
  onChange: (area: DeliveryArea) => void
  /** What delivery costs this bag in each area (0 = free); null = not known (the shop's charges could not be read). */
  prices: Record<DeliveryArea, number | null>
  currencyCode: string
  ref?: Ref<HTMLFieldSetElement>
  className?: string
}

export function DeliveryAreaPicker({ value, onChange, prices, currencyCode, ref, className }: Props) {
  const name = useId()
  return (
    <fieldset ref={ref} className={cn("min-w-0", className)}>
      <legend className="mb-1.5 text-sm font-bold text-ink">{t("bag.area.legend")}</legend>
      <div className="grid grid-cols-2 gap-2">
        {AREAS.map((area) => {
          const price = prices[area]
          return (
            <label key={area} className={pill}>
              <input type="radio" name={name} value={area} checked={value === area} onChange={() => onChange(area)} className={dot} />
              <span className="grid min-w-0 leading-tight">
                <span className="text-sm font-bold">{t(`bag.area.${area}`)}</span>
                {price === null ? null : (
                  <span className="text-[0.8125rem] text-muted tabular-nums">{price === 0 ? t("totals.free") : formatMoney(price, currencyCode)}</span>
                )}
              </span>
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
