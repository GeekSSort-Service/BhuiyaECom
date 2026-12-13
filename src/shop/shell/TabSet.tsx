"use client"
// The client half of RailTabs: the heading row, the tabs and the panels. WAI-ARIA tabs with a roving tabindex (the tabs guide;
// focusgroup is not in Safari or Firefox yet): one Tab stop, arrows move and wrap, Home/End, and the choice follows the focus
// (the panels are already in the page, so showing one costs nothing). The panels arrive from the server as HTML; the ones not
// chosen are hidden. The selected tab is marked by a 3 px brand-deep underline (a border, so it survives forced colours) and
// ink words, never colour alone; nothing about its size changes. "See all" follows the chosen tab.
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import { Arrow } from "@/shop/home/Arrow"
import { t } from "@/shop/i18n/t"

export type TabHead = { id: string; label: string; seeAllHref?: string | null }

type Props = { title: string; tabs: TabHead[]; panels: ReactNode[] }

const tabLook =
  "relative min-h-11 shrink-0 cursor-pointer px-1 text-[0.9375rem] font-bold whitespace-nowrap text-muted transition-colors duration-120 " +
  "hover:text-ink aria-selected:text-ink focus-visible:-outline-offset-2 " +
  "after:absolute after:inset-x-0 after:-bottom-px after:rounded-pill after:border-b-3 after:border-transparent aria-selected:after:border-brand-deep " +
  "forced-colors:aria-selected:after:border-[Highlight]"

export function TabSet({ title, tabs, panels }: Props) {
  const [active, setActive] = useState(0)
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const id = useId()
  const titleId = `${id}-title`
  const choose = (i: number, focus = false) => {
    const next = (i + tabs.length) % tabs.length
    setActive(next)
    const tab = refs.current[next]
    if (focus) tab?.focus()
    // only the tab row scrolls, never the page (container: "nearest" where it exists)
    tab?.scrollIntoView?.({ block: "nearest", inline: "nearest", container: "nearest" } as ScrollIntoViewOptions)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const to = { ArrowRight: active + 1, ArrowLeft: active - 1, Home: 0, End: tabs.length - 1 }[event.key]
    if (to === undefined) return
    event.preventDefault()
    choose(to, true)
  }
  const chosen = tabs[active]

  return (
    <>
      <div className="section-head">
        <h2 id={titleId} className="section-title">
          {title}
        </h2>
        {chosen?.seeAllHref ? (
          <a className="see-all" href={chosen.seeAllHref}>
            {t("rail.seeAll")} <span className="sr-only">{chosen.label}</span>
            <Arrow />
          </a>
        ) : null}
      </div>
      <div
        role="tablist"
        aria-labelledby={titleId}
        onKeyDown={onKeyDown}
        className="-mx-(--rail-bleed) mb-3 flex gap-6 overflow-x-auto border-b border-line px-(--rail-bleed) [scrollbar-width:none]"
      >
        {tabs.map((tab, i) => (
          <button
            key={tab.id}
            ref={(el) => {
              refs.current[i] = el
            }}
            id={`${id}-tab-${i}`}
            type="button"
            role="tab"
            aria-selected={i === active}
            tabIndex={i === active ? 0 : -1}
            onClick={() => choose(i)}
            className={tabLook}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {panels.map((panel, i) => (
        <div key={tabs[i]?.id ?? i} role="tabpanel" aria-labelledby={`${id}-tab-${i}`} hidden={i !== active}>
          {panel}
        </div>
      ))}
    </>
  )
}
