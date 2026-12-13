// Stock in words with a drawn mark: "In stock" (tick, leaf green), "Only 3 left" (warning, honey), "Sold out" (cross, grey).
// Inline (a span), so it fits in a price row, a paragraph or an option box. Contrast: fresh-deep on fresh-tint 7.08,
// accent-ink on accent-soft 6.63, muted on surface 6.18; the sold-out edge is line-strong (3.26 on surface).
import { t } from "@/shop/i18n/t"
import { cn } from "./cn"
import { Icon } from "./Icon"

type Props = ({ state: "in" | "out" } | { state: "low"; /** How many are left (the server's count). */ left: number }) & { className?: string }

const base = "stock inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-0.5 text-[0.8125rem] leading-snug font-bold"

export function StockNotice(props: Props) {
  const { state, className } = props
  if (state === "low") {
    return (
      <span data-state="low" className={cn(base, "border-transparent bg-accent-soft text-accent-ink", className)}>
        <Icon name="warning" size={14} />
        {t("stock.low", { n: props.left })}
      </span>
    )
  }
  return (
    <span data-state={state} className={cn(base, state === "in" ? "border-transparent bg-fresh-tint text-fresh-deep" : "border-line-strong bg-surface text-muted", className)}>
      <Icon name={state === "in" ? "check" : "close"} size={14} />
      {t(state === "in" ? "stock.in" : "stock.out")}
    </span>
  )
}
