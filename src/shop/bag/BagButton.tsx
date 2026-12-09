"use client"
// The bag in the header's `actions` area: an espresso pill on the tangerine bar (white on ink 17.3), the bag icon with the count
// on a tangerine disc (ink on brand 6.35), and the total from a tablet up. A link to the bag page that opens the drawer
// (useBagOpener). Its name carries the count and total ("Your bag, 3 items, K58.20"); changes are spoken by the shop's announcer,
// not by this button. The count pops once when it changes (motion-safe only).
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import { BAG_PAGE, useBagOpener } from "./opener"

export function BagButton({ className }: { className?: string }) {
  const { count, countText, totalText, onClick } = useBagOpener()
  const full = count > 0
  return (
    <a
      href={BAG_PAGE}
      onClick={onClick}
      aria-haspopup="dialog"
      className={cn(
        "relative inline-flex min-h-11 items-center gap-2.5 justify-self-end rounded-pill border border-transparent bg-ink ps-3 pe-3.5 font-bold text-white no-underline",
        "touch-manipulation tabular-nums transition-[background-color,scale] duration-120 ease-out [grid-area:actions] hover:bg-brand-deep motion-safe:active:scale-96",
        "forced-colors:border-[ButtonText]",
        className,
      )}
    >
      <span className="relative grid place-items-center">
        <Icon name="bag" size={24} />
        {full ? (
          <span
            key={count}
            aria-hidden="true"
            className="absolute -end-2.5 -top-2 grid h-5.5 min-w-5.5 place-items-center rounded-pill border-2 border-ink bg-brand px-1 text-xs font-extrabold text-ink motion-safe:animate-bump"
          >
            {count}
          </span>
        ) : null}
      </span>
      <span className="sr-only">
        {t("bag.name")}
        {full ? `, ${countText}, ${totalText}` : null}
      </span>
      <span aria-hidden="true" className={cn("text-[0.9375rem]", full ? "hidden md:inline" : "hidden")}>
        {totalText}
      </span>
      <span aria-hidden="true" className={cn("text-[0.9375rem]", full ? "md:hidden" : null)}>
        {t("bag.short")}
      </span>
    </a>
  )
}
