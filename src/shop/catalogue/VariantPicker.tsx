"use client"
// Choose a size or pack: a <fieldset> of real radios (arrow keys move and pick, as the browser does), each drawn as a chip-card
// with the option's name and its price. Picked = tangerine tint, doubled brand-deep edge and a tick (shape and colour). A
// sold-out option is dashed and muted, says "Sold out" in words, and cannot be picked. One option = nothing to choose: no picker.
import { useId } from "react"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import type { DetailVariant } from "./detail"

type Props = { variants: DetailVariant[]; value: string; onChange: (id: string) => void; currencyCode: string; className?: string }

const chip =
  "relative flex min-h-14 min-w-[7.5rem] cursor-pointer flex-col justify-center rounded-md border border-line-strong bg-card py-2 ps-3.5 pe-8 text-ink shadow-card " +
  "transition-[background-color,border-color,box-shadow] duration-120 ease-out hover:border-brand-deep " +
  "has-checked:border-brand-deep has-checked:bg-brand-tint has-checked:ring-1 has-checked:ring-inset has-checked:ring-brand-deep " +
  "has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-deep " +
  "has-disabled:cursor-not-allowed has-disabled:border-dashed has-disabled:bg-surface has-disabled:text-muted has-disabled:shadow-none has-disabled:hover:border-line-strong " +
  "forced-colors:has-checked:border-[Highlight] forced-colors:has-focus-visible:outline-[Highlight]"

export function VariantPicker({ variants, value, onChange, currencyCode, className }: Props) {
  const name = useId()
  if (variants.length < 2) return null
  return (
    <fieldset className={cn("min-w-0", className)}>
      <legend className="mb-2 text-[0.9375rem] font-semibold text-ink">{t("product.choose")}</legend>
      <div className="flex flex-wrap gap-2">
        {variants.map((variant) => (
          <label key={variant.id} className={chip}>
            <input
              type="radio"
              name={name}
              value={variant.id}
              checked={value === variant.id}
              disabled={variant.soldOut}
              onChange={() => onChange(variant.id)}
              className="peer sr-only"
            />
            <span className="font-bold leading-snug">{variant.title}</span>
            <span className="text-sm tabular-nums">
              {variant.soldOut ? t("stock.out") : formatMoney(variant.priceMinor, currencyCode)}
            </span>
            <span aria-hidden="true" className="absolute end-2 top-2 hidden size-5 place-items-center rounded-full bg-brand-deep text-white peer-checked:grid">
              <Icon name="check" size={14} />
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
