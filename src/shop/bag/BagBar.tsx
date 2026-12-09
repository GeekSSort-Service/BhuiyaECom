"use client"
// The bag on a phone, once it holds something: an espresso pill floating over the bottom edge, "View bag", the count and the
// total, a link to the bag page that opens the drawer (useBagOpener). Its name comes from its visible words ("View bag 1 item PGK 24.50"): a separate aria-label failed axe's label-in-name check because the count badge is visible text that the label did not repeat. Hidden from 48rem (the whole header, with its bag, sticks
// there). Safe-area insets keep it off the home bar; an in-flow spacer of its height after the footer means it never covers
// the footer's last row, and tokens.css scrolls a focused element clear of it. Not a live region: the announcer speaks changes.
import { t } from "@/shop/i18n/t"
import { Icon } from "@/shop/ui/Icon"
import { BAG_PAGE, useBagOpener } from "./opener"

export function BagBar() {
  const { count, countText, totalText, onBagPage, onClick } = useBagOpener()
  if (count <= 0 || onBagPage) return null
  return (
    <>
      <div aria-hidden="true" className="h-[calc(5rem+env(safe-area-inset-bottom,0px))] shrink-0 bg-night md:hidden" />
      <a
        href={BAG_PAGE}
        onClick={onClick}
        aria-haspopup="dialog"
        data-bag-bar=""
        className={
          "fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] z-30 flex min-h-14 items-center gap-3 rounded-pill border border-transparent " +
          "bg-ink py-2 ps-3 pe-2 text-white no-underline shadow-overlay touch-manipulation tabular-nums md:hidden " +
          "transition-[translate,opacity,scale] duration-200 ease-out-soft motion-safe:active:scale-98 starting:opacity-0 motion-safe:starting:translate-y-4 " +
          "forced-colors:border-[ButtonText]"
        }
      >
        <span className="relative grid size-10 shrink-0 place-items-center rounded-full bg-white/12">
          <Icon name="bag" size={22} />
          <span
            key={count}
            aria-hidden="true"
            className="absolute -end-1 -top-1 grid h-5.5 min-w-5.5 place-items-center rounded-pill border-2 border-ink bg-brand px-1 text-xs font-extrabold text-ink motion-safe:animate-bump"
          >
            {count}
          </span>
        </span>
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block text-[0.9375rem] font-bold">{t("bag.view")}</span>{" "}
          <span className="block text-[0.8125rem] text-night-text">{countText}</span>
        </span>{" "}
        <span className="inline-flex items-center gap-1 rounded-pill bg-brand py-2 ps-3.5 pe-2.5 text-base font-extrabold text-ink">
          {totalText}
          <Icon name="chevron-right" size={18} />
        </span>
      </a>
    </>
  )
}
