// How far the bag is from free delivery: "Add K5.00 more for free delivery" over a native <progress> (the progress guide: the
// element is a progressbar to assistive tech, named here by aria-label; the words carry the amount, the bar only shows it),
// then "Delivery is free". The caller hides it when the owner set no threshold. Props only; the amounts come from area.ts.
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"

type Props = {
  /** Toea still to add; 0 = free now. */
  leftMinor: number
  /** The owner's threshold, in toea (above 0). */
  freeOverMinor: number
  currencyCode: string
  className?: string
}

// custom styling needs appearance:none, and each browser's fill pseudo-element in its own rule (the progress guide)
const bar =
  "block h-2 w-full appearance-none overflow-clip rounded-pill border-0 bg-line [&::-webkit-progress-bar]:bg-transparent " +
  "[&::-webkit-progress-value]:rounded-pill [&::-webkit-progress-value]:bg-fresh [&::-webkit-progress-value]:transition-[inline-size] " +
  "[&::-webkit-progress-value]:duration-300 [&::-moz-progress-bar]:rounded-pill [&::-moz-progress-bar]:bg-fresh forced-colors:border"

export function FreeDeliveryProgress({ leftMinor, freeOverMinor, currencyCode, className }: Props) {
  if (leftMinor <= 0) {
    return (
      <p className={cn("flex items-center gap-1.5 text-sm font-bold text-fresh-deep", className)}>
        <Icon name="check" size={16} />
        {t("bag.free.done")}
      </p>
    )
  }
  return (
    <div className={cn("grid gap-1.5", className)}>
      <p className="text-sm text-ink tabular-nums">{t("bag.free.left", { amount: formatMoney(leftMinor, currencyCode) })}</p>
      <progress aria-label={t("bag.free.progress")} value={freeOverMinor - leftMinor} max={freeOverMinor} className={bar} />
    </div>
  )
}
