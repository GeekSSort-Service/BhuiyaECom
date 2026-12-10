"use client"
// The departments beside the home slides (wide screens), each with a fly-out of its sub-categories over the slides. The `navbar`
// guide's nested site navigation: a department is a link; one with sub-categories also has a button that controls a native
// popover="auto" placed right after it, so Esc, a tap outside and the focus return are the browser's, and Tab walks from the
// button into the panel. A resting mouse previews the panel (hover intent, so crossing the list does not flicker); a click pins
// it; touch and keyboard use the button. The panel is anchored to the whole list, so it is as tall as the list and moves no layout.
import { useEffect, useId, useRef, useState, type CSSProperties, type FocusEvent, type MouseEvent, type PointerEvent, type ToggleEvent } from "react"
import { t } from "@/shop/i18n/t"
import { HOVER_INTENT_MS, MegaMenuPanel } from "@/shop/shell/MegaMenuContent"
import { categoryHref, childrenOf, type MenuCategory } from "@/shop/shell/types"
import { Icon } from "@/shop/ui/Icon"
import { CategoryGlyph } from "./glyphs"

/** How long a previewed panel waits after the pointer leaves, so a slanted path from a row into the panel keeps it. */
const CLOSE_DELAY_MS = 220

export function HeroAisles({ categories }: { categories: MenuCategory[] }) {
  const base = useId().replace(/[^\w-]/g, "")
  const anchor = `--aisles-${base}`
  const nav = useRef<HTMLElement>(null)
  const [open, setOpen] = useState<string | null>(null)
  // true while the open panel is only a hover preview (not clicked): leaving the row closes it then
  const preview = useRef(false)
  const opening = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const closing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(
    () => () => {
      clearTimeout(opening.current)
      clearTimeout(closing.current)
    },
    [],
  )

  const panelId = (c: MenuCategory) => `aisle-${base}-${c.handle}`
  const panelOf = (c: MenuCategory) => document.getElementById(panelId(c))
  const hoverable = (event: PointerEvent) => event.pointerType !== "touch" && matchMedia("(hover: hover)").matches

  const enter = (c: MenuCategory) => (event: PointerEvent<HTMLLIElement>) => {
    clearTimeout(closing.current)
    if (!hoverable(event) || childrenOf(c).length === 0 || open === c.handle) return
    const button = event.currentTarget.querySelector("button") ?? undefined
    clearTimeout(opening.current)
    opening.current = setTimeout(() => {
      const panel = panelOf(c)
      if (!panel || panel.matches(":popover-open")) return
      // `source` makes the button the invoker, so Esc puts the focus back on it (browsers without it ignore the option)
      ;(panel.showPopover as (options?: { source?: HTMLElement }) => void)({ source: button })
      preview.current = true
    }, HOVER_INTENT_MS)
  }
  const leave = (c: MenuCategory) => () => {
    clearTimeout(opening.current)
    if (!preview.current || open !== c.handle) return
    closing.current = setTimeout(() => panelOf(c)?.hidePopover(), CLOSE_DELAY_MS)
  }
  // a click while previewing pins the panel open instead of closing it
  const pin = (c: MenuCategory) => (event: MouseEvent) => {
    if (preview.current && open === c.handle) {
      event.preventDefault()
      preview.current = false
    }
  }
  // Tab or Shift+Tab out of a department closes its panel
  const focusOut = (c: MenuCategory) => (event: FocusEvent<HTMLLIElement>) => {
    const next = event.relatedTarget
    if (next instanceof Node && !event.currentTarget.contains(next) && open === c.handle) panelOf(c)?.hidePopover()
  }
  const toggled = (c: MenuCategory) => (event: ToggleEvent<HTMLDivElement>) => {
    if (event.newState === "open") {
      setOpen(c.handle)
      placeWithoutAnchors(event.currentTarget, nav.current)
    } else {
      preview.current = false
      setOpen((now) => (now === c.handle ? null : now))
    }
  }

  return (
    <nav ref={nav} className="hero-aisles" aria-label={t("home.aisles")} style={{ anchorName: anchor } as CSSProperties}>
      <ul role="list">
        {categories.map((c) => {
          const subs = childrenOf(c).length > 0
          return (
            <li key={c.id} className="aisle" data-open={open === c.handle || undefined} onPointerEnter={enter(c)} onPointerLeave={leave(c)} onBlur={focusOut(c)}>
              <a className="aisle-link" href={categoryHref(c)}>
                <span className="aisle-art" aria-hidden="true">
                  <CategoryGlyph name={c.name} />
                </span>
                <span className="aisle-name">{c.name}</span>
              </a>
              {subs ? (
                <>
                  <button
                    type="button"
                    className="aisle-more"
                    popoverTarget={panelId(c)}
                    aria-controls={panelId(c)}
                    aria-expanded={open === c.handle}
                    aria-label={t("home.aisles.more", { name: c.name })}
                    onClick={pin(c)}
                  >
                    <Icon name="chevron-right" size={16} />
                  </button>
                  <div id={panelId(c)} popover="auto" className="aisle-flyout" style={{ positionAnchor: anchor } as CSSProperties} onToggle={toggled(c)}>
                    <MegaMenuPanel category={c} />
                  </div>
                </>
              ) : null}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}

/** Without CSS anchor positioning a popover would sit in the middle of the screen: put it beside the list by hand instead. */
function placeWithoutAnchors(panel: HTMLElement, list: HTMLElement | null) {
  if (!list || CSS.supports("anchor-name", "--a")) return
  const box = list.getBoundingClientRect()
  panel.style.top = `${box.top}px`
  panel.style.left = `${box.right + 12}px`
  panel.style.height = `${box.height}px`
}
