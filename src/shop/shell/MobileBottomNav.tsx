"use client"
// The phone's bottom bar (under 48rem): Home, Categories (opens the drawer through `onCategories`), Search, Bag and Account.
// One <nav>; links stay links (aria-current="page" on the page the shopper is on), Categories is a button that says whether
// the drawer is open. The current item gets a gold pill behind its icon and bold words (shape, not colour alone).
// It is --bottom-nav-h tall plus the home-bar inset; tokens.css keeps that much room at the page's foot while it is on the
// page ([data-bottom-nav]). While a text field has the focus the phone keyboard is up: the bar slides away and is inert,
// so it neither sits on the keyboard nor takes a tap meant for the field.
import { useEffect, useState, type ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import { ShellIcon } from "./ShellIcon"

export type BottomNavItem = "home" | "search" | "bag" | "account"

type Props = {
  onCategories: () => void
  /** The drawer is open (the Categories button says so). */
  categoriesOpen?: boolean
  /** The page the shopper is on. */
  current?: BottomNavItem
  bagCount?: number
  bagHref?: string
  className?: string
}

const typing = (el: Element | null) =>
  el instanceof HTMLTextAreaElement ||
  (el instanceof HTMLElement && el.isContentEditable) ||
  (el instanceof HTMLInputElement && !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"].includes(el.type))

const item =
  "group relative flex min-h-12 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-md text-[0.6875rem] font-semibold " +
  "leading-tight text-muted no-underline touch-manipulation transition-colors duration-120 hover:text-brand-deep focus-visible:-outline-offset-3 " +
  "aria-[current=page]:font-extrabold aria-[current=page]:text-ink aria-expanded:font-extrabold aria-expanded:text-ink"
const pill =
  "grid h-7 w-12 place-items-center rounded-pill border border-transparent transition-colors duration-120 " +
  "group-aria-[current=page]:bg-brand group-aria-expanded:bg-brand forced-colors:group-aria-[current=page]:border-[Highlight]"

function Item({ icon, label, badge, more }: { icon: ReactNode; label: string; badge?: ReactNode; /** Heard after the label. */ more?: string }) {
  return (
    <>
      <span className={pill}>
        <span className="relative">
          {icon}
          {badge}
        </span>
      </span>
      <span>
        {label}
        {more ? <span className="sr-only">{more}</span> : null}
      </span>
    </>
  )
}

export function MobileBottomNav({ onCategories, categoriesOpen = false, current, bagCount = 0, bagHref = "/bag", className }: Props) {
  const [keyboard, setKeyboard] = useState(false)
  useEffect(() => {
    const check = () => setKeyboard(typing(document.activeElement))
    document.addEventListener("focusin", check)
    document.addEventListener("focusout", check)
    return () => {
      document.removeEventListener("focusin", check)
      document.removeEventListener("focusout", check)
    }
  }, [])
  const at = (name: BottomNavItem) => (current === name ? "page" : undefined)
  // the badge is hidden from screen readers; the count is heard after the visible word instead ("Bag, 3 items")
  const bagMore = bagCount > 0 ? `, ${bagCount === 1 ? t("bag.one") : t("bag.many", { n: bagCount })}` : undefined

  return (
    <div
      data-bottom-nav=""
      data-keyboard={keyboard ? "open" : undefined}
      inert={keyboard}
      className={cn(
        "fixed inset-x-0 bottom-0 z-30 box-content h-(--bottom-nav-h) border-t border-line bg-card/95 pb-[env(safe-area-inset-bottom,0px)] shadow-[0_-8px_24px_-16px_color-mix(in_oklab,var(--color-ink)_35%,transparent)] backdrop-blur-md md:hidden",
        "transition-[translate,opacity] duration-200 ease-out-soft data-keyboard:pointer-events-none data-keyboard:translate-y-full data-keyboard:opacity-0 motion-reduce:data-keyboard:translate-y-0",
        "forced-colors:border-[CanvasText]",
        className,
      )}
    >
      <nav aria-label={t("shell.nav.label")} className="h-full">
        <ul role="list" className="mx-auto flex h-full max-w-lg items-stretch px-1 py-1">
          <li className="flex flex-1">
            <a href="/" aria-current={at("home")} className={item}>
              <Item icon={<ShellIcon name="home" size={22} />} label={t("nav.home")} />
            </a>
          </li>
          <li className="flex flex-1">
            <button type="button" aria-expanded={categoriesOpen} onClick={onCategories} className={item}>
              <Item icon={<ShellIcon name="grid" size={22} />} label={t("shell.nav.categories")} />
            </button>
          </li>
          <li className="flex flex-1">
            <a href="/search" aria-current={at("search")} className={item}>
              <Item icon={<Icon name="search" size={22} />} label={t("shell.nav.search")} />
            </a>
          </li>
          <li className="flex flex-1">
            <a href={bagHref} aria-current={at("bag")} className={item}>
              <Item
                icon={<Icon name="bag" size={22} />}
                label={t("bag.short")}
                more={bagMore}
                badge={
                  bagCount > 0 ? (
                    <span aria-hidden="true" className="absolute start-3 -top-2 grid h-4.5 min-w-4.5 place-items-center rounded-pill border-2 border-card bg-ink px-1 text-[0.625rem] font-extrabold text-white tabular-nums">
                      {bagCount > 99 ? "99+" : bagCount}
                    </span>
                  ) : null
                }
              />
            </a>
          </li>
          <li className="flex flex-1">
            <a href="/account" aria-current={at("account")} className={item}>
              <Item icon={<ShellIcon name="user" size={22} />} label={t("shell.nav.account")} />
            </a>
          </li>
        </ul>
      </nav>
    </div>
  )
}
