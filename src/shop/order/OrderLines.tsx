// The lines of an order or a checkout: a small picture with the quantity on a badge, the name (two lines at most), the size,
// and the line total. The badge is drawn for the eye; "Quantity 2" is said in words for a screen reader. The picture is
// decorative (the name is beside it). Server-safe; used by the checkout summary, the confirmation and (later) account orders.
import type { SummaryLine } from "@/shop/checkout/types"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { cn } from "@/shop/ui/cn"
import { ProductImage } from "@/shop/ui/ProductImage"

type Props = {
  lines: SummaryLine[]
  currencyCode: string
  /** The list's name ("Items in your order"). */
  label: string
  className?: string
}

export function OrderLines({ lines, currencyCode, label, className }: Props) {
  return (
    <ul aria-label={label} className={cn("grid gap-3", className)}>
      {lines.map((line) => (
        <li key={line.id} className="flex items-center gap-3.5">
          <span className="relative shrink-0">
            <ProductImage src={line.imageUrl} alt="" size={112} className="size-14 rounded-md border border-line bg-card p-1" />
            <span
              aria-hidden="true"
              className="absolute -end-1.5 -top-1.5 grid h-5.5 min-w-5.5 place-items-center rounded-pill bg-ink px-1.5 text-xs font-bold text-white tabular-nums forced-colors:border"
            >
              {line.quantity}
            </span>
          </span>
          <span className="grid min-w-0 flex-1 gap-0.5">
            <span className="line-clamp-2 text-[0.9375rem] font-semibold leading-snug text-ink">{line.title}</span>
            {line.variantTitle ? <span className="text-sm text-muted">{line.variantTitle}</span> : null}
            <span className="sr-only">{t("checkout.summary.qty", { n: line.quantity })}</span>
          </span>
          <span className="shrink-0 text-[0.9375rem] font-bold text-ink tabular-nums">{formatMoney(line.lineMinor, currencyCode)}</span>
        </li>
      ))}
    </ul>
  )
}
