"use client"
// The inside of the desktop category menu: the top categories as a vertical list of tabs on the left, the chosen one's
// sub-categories (and their children) as columns of links on the right. A category is chosen by a click, by the keyboard
// (arrows, Home, End: the choice follows the focus, the tabs guide) or by a pointer that rests on it for a moment (hover
// intent, so a pointer crossing the list on its way to the links does not switch it). Never by hover alone: touch and
// keyboard reach everything. Every panel's links are in the server HTML; the ones not chosen are hidden.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"
import { CategoryGlyph } from "@/shop/home/glyphs"
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import { categoryHref, childrenOf, type MenuCategory } from "./types"

/** How long a pointer must rest on a category before it is chosen. */
export const HOVER_INTENT_MS = 140

const contains = (c: MenuCategory, handle: string): boolean => c.handle === handle || childrenOf(c).some((k) => contains(k, handle))

const tabLook =
  "group relative flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-md py-1.5 ps-3 pe-2 text-start text-[0.9375rem] font-semibold " +
  "text-ink transition-colors duration-120 hover:bg-card hover:text-brand-deep focus-visible:-outline-offset-3 " +
  "aria-selected:bg-card aria-selected:text-brand-deep aria-selected:shadow-card " +
  "before:absolute before:inset-y-2.5 before:start-0 before:rounded-pill before:border-s-4 before:border-transparent " +
  "aria-selected:before:border-brand forced-colors:aria-selected:before:border-[Highlight]"

type Props = { categories: MenuCategory[]; /** The category page the shopper is on: its top category is chosen first. */ currentHandle?: string }

export function MegaMenuContent({ categories, currentHandle }: Props) {
  const start = currentHandle ? Math.max(0, categories.findIndex((c) => contains(c, currentHandle))) : 0
  const [active, setActive] = useState(start)
  const tabs = useRef<(HTMLButtonElement | null)[]>([])
  const panels = useRef<(HTMLDivElement | null)[]>([])
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const id = useId()
  useEffect(() => () => clearTimeout(timer.current), [])

  const move = (i: number) => {
    const next = (i + categories.length) % categories.length
    setActive(next)
    tabs.current[next]?.focus()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => move(active + 1),
      ArrowUp: () => move(active - 1),
      Home: () => move(0),
      End: () => move(categories.length - 1),
      // into the links of the chosen category, the way the eye goes
      ArrowRight: () => panels.current[active]?.querySelector("a")?.focus(),
    }
    const run = keys[event.key]
    if (!run) return
    event.preventDefault()
    run()
  }
  const rest = (i: number) => (event: PointerEvent) => {
    if (event.pointerType === "touch") return
    clearTimeout(timer.current)
    timer.current = setTimeout(() => setActive(i), HOVER_INTENT_MS)
  }
  const leave = () => clearTimeout(timer.current)

  return (
    <div className="grid h-full min-h-0 grid-cols-[17rem_minmax(0,1fr)]">
      <div
        role="tablist"
        aria-orientation="vertical"
        aria-label={t("categories.nav")}
        onKeyDown={onKeyDown}
        className="grid min-h-0 auto-rows-max gap-0.5 overflow-y-auto overscroll-contain border-e border-line bg-surface p-2"
      >
        {categories.map((c, i) => (
          <button
            key={c.id}
            ref={(el) => {
              tabs.current[i] = el
            }}
            id={`${id}-tab-${i}`}
            type="button"
            role="tab"
            aria-selected={i === active}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            onPointerEnter={rest(i)}
            onPointerLeave={leave}
            className={tabLook}
          >
            <span
              aria-hidden="true"
              className="grid size-8 shrink-0 place-items-center rounded-md bg-brand-tint text-brand-deep [&_.glyph-letter]:font-display [&_.glyph-letter]:text-sm [&_.glyph-letter]:font-extrabold [&_svg]:size-[1.125rem]"
            >
              <CategoryGlyph name={c.name} />
            </span>
            <span className="min-w-0 flex-1">{c.name}</span>
            <Icon name="chevron-right" size={16} className="text-brand-deep opacity-0 transition-opacity group-hover:opacity-60 group-aria-selected:opacity-100" />
          </button>
        ))}
      </div>
      {categories.map((c, i) => (
        <div
          key={c.id}
          ref={(el) => {
            panels.current[i] = el
          }}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${i}`}
          hidden={i !== active}
          className="col-start-2 row-start-1 min-h-0 overflow-y-auto overscroll-contain"
        >
          <MegaMenuPanel category={c} />
        </div>
      ))}
    </div>
  )
}

/** One top category's sub-categories as columns of links, under its name and a "See all" link. Also the home page's fly-out (HeroAisles). */
export function MegaMenuPanel({ category }: { category: MenuCategory }) {
  const subs = childrenOf(category)
  return (
    <div className="px-7 py-5">
      <div className="mb-4 flex items-center justify-between gap-4 border-b border-line pb-3">
        <p className="font-display text-xl font-extrabold">{category.name}</p>
        <a
          href={categoryHref(category)}
          className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-pill bg-brand-tint px-4 text-sm font-bold text-brand-deep no-underline transition-colors duration-120 hover:bg-brand-tint-strong"
        >
          {t("shell.menu.seeAll", { name: category.name })}
          <Icon name="chevron-right" size={16} />
        </a>
      </div>
      {subs.length > 0 ? (
        <ul role="list" className="columns-[12rem] gap-8">
          {subs.map((s) => (
            <li key={s.id} className="mb-4 break-inside-avoid">
              <a href={categoryHref(s)} className={cn(linkLook, "font-bold text-ink")}>
                {s.name}
              </a>
              {childrenOf(s).length > 0 ? (
                <ul role="list" className="mt-0.5 grid">
                  {childrenOf(s).map((k) => (
                    <li key={k.id}>
                      <a href={categoryHref(k)} className={cn(linkLook, "min-h-9 text-sm text-muted")}>
                        {k.name}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

// 36 px rows, close together like a printed list; on a desktop pointer that is well over the 24 px minimum (WCAG 2.5.8)
const linkLook =
  "-mx-2 flex min-h-10 items-center rounded-sm px-2 leading-snug no-underline transition-colors duration-120 hover:bg-brand-tint hover:text-brand-deep"
