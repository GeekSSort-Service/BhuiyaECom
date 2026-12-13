// The desktop "Shop by category" menu (from 64rem; phones use CategoryDrawer). The navbar guide: a button controls a native
// popover="auto" placed right after it, so the browser gives light dismiss, Esc, and the focus back to the button; Tab from the
// button walks into the panel. These are links, so no menu roles. The panel hangs under the button through its implicit anchor
// (position-area), flips sideways near the edge, and falls back to a fixed spot where anchor positioning is missing.
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import { MegaMenuContent } from "./MegaMenuContent"
import { ShellIcon } from "./ShellIcon"
import type { MenuCategory } from "./types"

export { HOVER_INTENT_MS } from "./MegaMenuContent"

const trigger =
  "inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-pill border border-transparent bg-brand-tint px-4 text-[0.9375rem] font-bold text-ink " +
  "transition-colors duration-120 hover:bg-brand-tint-strong group-has-[:popover-open]/mega:bg-brand group-has-[:popover-open]/mega:border-brand-strong " +
  "forced-colors:border-[ButtonText]"

const panel =
  "m-0 mt-2 h-[min(34rem,calc(100%-1rem))] w-[min(66rem,calc(100vw-3rem))] overflow-hidden rounded-xl border border-line bg-card p-0 text-ink " +
  "shadow-overlay [inset:auto] [position-area:block-end_span-inline-end] [position-try-fallbacks:flip-inline] " +
  "not-supports-[position-area:block-end]:fixed not-supports-[position-area:block-end]:top-36 not-supports-[position-area:block-end]:start-6 not-supports-[position-area:block-end]:h-[min(34rem,calc(100dvh-11rem))] " +
  "opacity-0 open:opacity-100 starting:open:opacity-0 motion-safe:-translate-y-2 motion-safe:open:translate-y-0 motion-safe:starting:open:-translate-y-2 " +
  "transition-[opacity,translate,display,overlay] duration-180 ease-out-soft transition-discrete " +
  "backdrop:bg-ink/10 forced-colors:border-[CanvasText]"

type Props = {
  categories: MenuCategory[]
  /** The category page the shopper is on: its top category is shown first. */
  currentHandle?: string
  /** Unique on the page: names the panel. */
  id?: string
  className?: string
}

export function CategoryMegaMenu({ categories, currentHandle, id = "mega-menu", className }: Props) {
  if (categories.length === 0) return null
  return (
    <div className={cn("group/mega hidden lg:block", className)}>
      <button type="button" popoverTarget={id} aria-controls={id} className={trigger}>
        <ShellIcon name="menu" />
        <span>{t("categories.button")}</span>
        <Icon name="chevron-down" size={16} className="motion-safe:transition-transform group-has-[:popover-open]/mega:rotate-180" />
      </button>
      <div id={id} popover="auto" className={panel}>
        <MegaMenuContent categories={categories} currentHandle={currentHandle} />
      </div>
    </div>
  )
}
