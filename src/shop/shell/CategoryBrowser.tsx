"use client"
// The category tree as a drill-down list for a phone (inside CategoryDrawer): the top categories first; a tap on one with
// sub-categories shows them, with a Back row and a "See all" link; a category without any is a plain link. The stack
// drill-down guide's focus rules: a new level puts the focus on its Back button, Back puts it on the row it came from,
// and a polite status says where the shopper is (the focus alone would only say "Back to ..."). Rows are 56 px.
import { useEffect, useRef, useState } from "react"
import { CategoryGlyph } from "@/shop/home/glyphs"
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import { categoryHref, childrenOf, type MenuCategory } from "./types"

const row =
  "flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-md px-3 text-start text-base font-semibold text-ink no-underline " +
  "transition-colors duration-120 hover:bg-brand-tint hover:text-brand-deep focus-visible:-outline-offset-3 active:bg-brand-tint"

const countLabel = (c: MenuCategory) => {
  const n = childrenOf(c).length
  return n === 1 ? t("shell.menu.countOne", { name: c.name }) : t("shell.menu.count", { name: c.name, n })
}

type Props = {
  categories: MenuCategory[]
  /** Handles of the categories to start inside (the gallery shows a drilled state this way). */
  initialPath?: string[]
}

function walk(categories: MenuCategory[], handles: string[]): MenuCategory[] {
  const path: MenuCategory[] = []
  let level = categories
  for (const handle of handles) {
    const next = level.find((c) => c.handle === handle)
    if (!next) break
    path.push(next)
    level = childrenOf(next)
  }
  return path
}

export function CategoryBrowser({ categories, initialPath = [] }: Props) {
  const [path, setPath] = useState(() => walk(categories, initialPath))
  const [status, setStatus] = useState("")
  const box = useRef<HTMLDivElement>(null)
  // where the focus goes after the next render: the Back button, or the row (by handle) the shopper came back to
  const focusNext = useRef<string | null>(null)

  useEffect(() => {
    const target = focusNext.current
    focusNext.current = null
    if (!target || !box.current) return
    const el = target === "back" ? box.current.querySelector<HTMLElement>("[data-back]") : box.current.querySelector<HTMLElement>(`[data-handle="${CSS.escape(target)}"]`)
    el?.focus()
  }, [path])

  const here = path.at(-1)
  const rows = here ? childrenOf(here) : categories
  const open = (c: MenuCategory) => {
    focusNext.current = "back"
    setPath([...path, c])
    setStatus(countLabel(c))
  }
  const back = () => {
    focusNext.current = here?.handle ?? null
    const up = path.slice(0, -1)
    setPath(up)
    setStatus(up.at(-1)?.name ?? t("shell.menu.all"))
  }

  return (
    <div ref={box} className="grid gap-1">
      {here ? (
        <>
          <button type="button" data-back="" onClick={back} aria-label={t("shell.menu.back", { name: path.at(-2)?.name ?? t("shell.menu.all") })} className={cn(row, "min-h-11 text-[0.9375rem] text-brand-deep")}>
            <Icon name="chevron-left" size={20} />
            <span>{path.at(-2)?.name ?? t("shell.menu.all")}</span>
          </button>
          <h2 className="mt-1 px-3 font-display text-2xl font-extrabold leading-tight">{here.name}</h2>
          <a href={categoryHref(here)} className={cn(row, "my-1 justify-between bg-brand-tint font-bold text-brand-deep hover:bg-brand-tint-strong")}>
            {t("shell.menu.seeAll", { name: here.name })}
            <Icon name="chevron-right" size={20} />
          </a>
        </>
      ) : (
        <h2 className="px-3 pb-1 text-sm font-bold text-muted">{t("shell.menu.all")}</h2>
      )}
      <ul role="list" className="grid divide-y divide-line">
        {rows.map((c) => {
          const art = !here ? (
            <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-tint text-brand-deep [&_.glyph-letter]:font-display [&_.glyph-letter]:font-extrabold [&_svg]:size-5">
              <CategoryGlyph name={c.name} />
            </span>
          ) : null
          return (
            <li key={c.id} className="py-0.5">
              {childrenOf(c).length > 0 ? (
                <button type="button" data-handle={c.handle} aria-label={countLabel(c)} onClick={() => open(c)} className={row}>
                  {art}
                  <span className="min-w-0 flex-1">{c.name}</span>
                  <Icon name="chevron-right" size={20} className="text-muted" />
                </button>
              ) : (
                <a href={categoryHref(c)} className={row}>
                  {art}
                  <span className="min-w-0 flex-1">{c.name}</span>
                </a>
              )}
            </li>
          )
        })}
      </ul>
      <p role="status" className="sr-only">
        {status}
      </p>
    </div>
  )
}
