// The checkout's one button, always with the total: at the end of the form from 64rem, and stuck to the bottom of the screen on
// a phone. Sticky, not fixed: it is the last child of the checkout form, which runs the whole column, so it stays in view while
// the shopper fills the form and never covers the footer. On a phone it bleeds to the screen edges (the page gutter) with
// safe-area padding for the home bar (the form-factor guide); tokens.css scrolls a focused field clear of it.
// In the checkout popup (`inDialog`) it is stuck to the bottom of the popup's scrolling box at every width, edge to edge of
// that box (its px-5 / pb-4 padding; sticky counts from inside the padding, hence -bottom-4), with what the shopper saves
// above the button (the popup's fixed footer).
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"

type Props = {
  /** The total in words ("K52.00"). */
  total: string
  pending?: boolean
  /** "You save K5.00", shown above the button when given. */
  saved?: string
  inDialog?: boolean
  className?: string
}

const onPage =
  "sticky bottom-[var(--bottom-nav-space,0px)] z-10 mx-[calc(var(--gutter)*-1)] border-t border-line bg-card px-(--gutter) pt-3 " +
  "pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] shadow-overlay lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none"
const inPopup = "sticky -bottom-4 z-10 -mx-5 -mb-4 border-t border-line bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))] shadow-overlay"

export function PlaceOrderBar({ total, pending, saved, inDialog, className }: Props) {
  return (
    <div data-checkout-bar="" className={cn(inDialog ? inPopup : onPage, className)}>
      {saved ? <p className="mb-2 text-center text-sm font-bold text-fresh-deep">{saved}</p> : null}
      <Button type="submit" full pending={pending} className="min-h-13 text-base">
        {t("checkout.place")} · <span className="tabular-nums">{total}</span>
      </Button>
    </div>
  )
}
