"use client"
// One line of the bag, from props only (BagLine wires it to the bag; the gallery shows its states). Picture, name (a link to the
// product), option, unit price (with the regular one struck out), the stepper (minus at 1 removes), the line total and a
// remove button named after the product. Saving: aria-busy, the picture fades (words keep their contrast), the number turns brand-deep. Its own refusal stays beside it in words.
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { cn } from "@/shop/ui/cn"
import { IconButton } from "@/shop/ui/IconButton"
import { ProductImage } from "@/shop/ui/ProductImage"
import { QuantityStepper } from "@/shop/ui/QuantityStepper"
import { StockNotice } from "@/shop/ui/StockNotice"
import { BagError } from "./BagError"
import type { BagLine } from "./types"

/** Below this many left, the line says "Only N left" before the shopper reaches the limit. */
const FEW_LEFT = 5
/** A single-variant product's option name says nothing to a shopper. */
const PLAIN_OPTION = /^(default( variant)?|one)$/i

type Props = {
  line: BagLine
  currencyCode: string
  /** The number to show (the stepper's, which may run ahead of the server's). */
  quantity: number
  pending?: boolean
  error?: string
  onQuantity: (next: number) => void
  onRemove: () => void
  className?: string
}

export function BagLineView({ line, currencyCode, quantity, pending, error, onQuantity, onRemove, className }: Props) {
  const option = line.variantTitle && line.variantTitle !== line.title && !PLAIN_OPTION.test(line.variantTitle) ? line.variantTitle : null
  return (
    <li aria-busy={pending || undefined} className={cn("grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-3 gap-y-2 py-4", className)}>
      <a href={`/product/${line.handle}`} tabIndex={-1} aria-hidden="true" className="self-start transition-opacity duration-180 in-aria-busy:opacity-50">
        <ProductImage src={line.imageUrl} alt="" size={160} className="rounded-md border border-line p-[8%]" />
      </a>
      <div className="grid min-w-0 content-start gap-0.5">
        <div className="flex items-start gap-1">
          <a href={`/product/${line.handle}`} className="line-clamp-2 min-w-0 flex-1 pt-1 text-[0.9375rem] font-semibold leading-snug text-ink no-underline hover:text-brand-deep hover:underline">
            {line.title}
          </a>
          <IconButton icon="close" label={line.bundle ? t("qty.removeBundle", { name: line.bundle.title || line.title }) : t("qty.remove", { name: line.title })} onClick={onRemove} className="-me-2 -mt-1.5 text-muted" />
        </div>
        {option ? <p className="text-sm text-muted">{option}</p> : null}
        {line.bundle ? <p className="text-sm font-semibold text-fresh-deep">{t("bag.partOf", { name: line.bundle.title || line.title })}</p> : null}
        <div className="flex flex-wrap items-baseline gap-x-1.5 text-sm text-muted tabular-nums">
          <span>{t("bag.each", { price: formatMoney(line.unitMinor, currencyCode) })}</span>
          {line.wasUnitMinor ? (
            <>
              <s aria-hidden="true">{formatMoney(line.wasUnitMinor, currencyCode)}</s>
              <span className="sr-only">{t("price.was", { price: formatMoney(line.wasUnitMinor, currencyCode) })}</span>
            </>
          ) : null}
        </div>
        {line.maxQuantity === 0 ? (
          <StockNotice state="out" className="mt-1 justify-self-start" />
        ) : line.maxQuantity <= FEW_LEFT && quantity < line.maxQuantity ? (
          <StockNotice state="low" left={line.maxQuantity} className="mt-1 justify-self-start" />
        ) : null}
      </div>
      <div className="col-span-2 flex items-start justify-between gap-3 ps-[5.25rem]">
        {/* none left: the number cannot change, the remove button above takes it out */}
        {line.bundle ? (
          <span className="pt-2.5 text-sm text-muted tabular-nums">{quantity > 1 ? `× ${quantity}` : ""}</span>
        ) : (
          <QuantityStepper value={quantity} min={0} max={Math.max(line.maxQuantity, 1)} label={line.title} pending={pending} disabled={line.maxQuantity === 0} onChange={onQuantity} />
        )}
        <p className="pt-2.5 text-base font-extrabold tabular-nums">{formatMoney(line.lineMinor, currencyCode)}</p>
      </div>
      <BagError text={error} className="col-span-2 ps-[5.25rem]" />
    </li>
  )
}
