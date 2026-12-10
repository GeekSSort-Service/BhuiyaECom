"use client"
// The one client island of the home sections: buttons that move a natively scrolling, snapping track (the `carousel` guide).
// The track itself is server HTML and works without this script (swipe, trackpad, keyboard); these only add the buttons.
import { useEffect, useRef, useState } from "react"
import { t } from "@/shop/i18n/t"

const itemsOf = (track: HTMLElement) => Array.from(track.children) as HTMLElement[]
/** Where an item starts, from the first item: the track's padding and scroll padding cancel out. */
const startOf = (track: HTMLElement, item: HTMLElement) => item.offsetLeft - (itemsOf(track)[0]?.offsetLeft ?? 0)
const nearest = (track: HTMLElement) => {
  const gaps = itemsOf(track).map((item) => Math.abs(startOf(track, item) - track.scrollLeft))
  return gaps.indexOf(Math.min(...gaps))
}
/** Runs `handler` when scrolling settles: `scrollend`, or a short pause in `scroll` where it is missing. */
function onSettle(track: HTMLElement, handler: () => void) {
  if ("onscrollend" in window) {
    track.addEventListener("scrollend", handler)
    return () => track.removeEventListener("scrollend", handler)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  const debounced = () => {
    clearTimeout(timer)
    timer = setTimeout(handler, 120)
  }
  track.addEventListener("scroll", debounced, { passive: true })
  return () => {
    clearTimeout(timer)
    track.removeEventListener("scroll", debounced)
  }
}

const Chevron = ({ back }: { back?: boolean }) => (
  <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
    <path d={back ? "m14.5 6-6 6 6 6" : "m9.5 6 6 6-6 6"} />
  </svg>
)

/** Previous/next (they wrap round), one marker per slide, and a polite status that speaks only after the shopper moved it. */
export function CarouselControls({ trackId, count }: { trackId: string; count: number }) {
  const [current, setCurrent] = useState(0)
  const [status, setStatus] = useState("")
  const at = useRef(0)
  const pending = useRef<number | null>(null)
  const settled = useRef(0)
  const mark = (index: number) => {
    at.current = index
    setCurrent(index)
  }

  useEffect(() => {
    const track = document.getElementById(trackId)
    if (!track) return
    let frame = 0
    const onScroll = () => {
      if (pending.current !== null || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        mark(nearest(track))
      })
    }
    track.addEventListener("scroll", onScroll, { passive: true })
    const stop = onSettle(track, () => {
      pending.current = null
      const index = nearest(track)
      mark(index)
      if (index !== settled.current) setStatus(t("home.hero.status", { n: index + 1, total: count }))
      settled.current = index
    })
    return () => {
      cancelAnimationFrame(frame)
      track.removeEventListener("scroll", onScroll)
      stop()
    }
  }, [trackId, count])

  const go = (index: number) => {
    const track = document.getElementById(trackId)
    const target = (index + count) % count
    const item = track ? itemsOf(track)[target] : undefined
    mark(target)
    if (!track || !item) return
    const left = startOf(track, item)
    // no scroll happens when the track is already there, so nothing would clear a pending target
    pending.current = Math.abs(left - track.scrollLeft) < 1 ? null : target
    track.scrollTo({ left })
  }
  const step = (by: number) => go((pending.current ?? at.current) + by)

  return (
    <>
      <div className="hero-arrows">
        <button type="button" className="hero-arrow" aria-controls={trackId} aria-label={t("home.hero.prev")} onClick={() => step(-1)}>
          <Chevron back />
        </button>
        <button type="button" className="hero-arrow" aria-controls={trackId} aria-label={t("home.hero.next")} onClick={() => step(1)}>
          <Chevron />
        </button>
      </div>
      <div className="hero-dots" role="group" aria-label={t("home.hero.markers")}>
        {Array.from({ length: count }, (_, i) => (
          <button key={i} type="button" aria-controls={trackId} aria-label={t("home.hero.goTo", { n: i + 1 })} aria-current={i === current ? "true" : undefined} onClick={() => go(i)} />
        ))}
      </div>
      <p className="sr-only" role="status">
        {status}
      </p>
    </>
  )
}

type Edges = { overflow: boolean; start: boolean; end: boolean }

/** Back/more buttons for a row of cards, shown only when the row is wider than its box; a page of whole cards per press. */
export function RailControls({ trackId }: { trackId: string }) {
  const [edges, setEdges] = useState<Edges>({ overflow: false, start: true, end: false })

  useEffect(() => {
    const track = document.getElementById(trackId)
    if (!track) return
    let frame = 0
    const measure = () => {
      frame = 0
      const max = track.scrollWidth - track.clientWidth
      const next = { overflow: max > 1, start: track.scrollLeft <= 1, end: track.scrollLeft >= max - 1 }
      setEdges((was) => (was.overflow === next.overflow && was.start === next.start && was.end === next.end ? was : next))
    }
    const later = () => {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    measure()
    track.addEventListener("scroll", later, { passive: true })
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(later)
    resize?.observe(track)
    return () => {
      cancelAnimationFrame(frame)
      track.removeEventListener("scroll", later)
      resize?.disconnect()
    }
  }, [trackId])

  const page = (direction: 1 | -1) => {
    const track = document.getElementById(trackId)
    if (!track) return
    const items = itemsOf(track)
    const view = track.clientWidth
    const from = track.scrollLeft
    let left = 0
    if (direction > 0) {
      // the first card that is not wholly in view becomes the first one
      const item = items.find((el) => startOf(track, el) + el.offsetWidth > from + view + 1)
      left = item ? startOf(track, item) : track.scrollWidth
    } else {
      // the page before: it ends where the first card in view starts
      const first = items.find((el) => startOf(track, el) >= from - 1) ?? items[0]
      const want = first ? startOf(track, first) - view : 0
      const item = items.find((el) => startOf(track, el) >= want - 1)
      left = item ? startOf(track, item) : 0
    }
    track.scrollTo({ left })
  }

  if (!edges.overflow) return null
  // aria-disabled, not disabled: a focused button that became disabled would drop the keyboard focus to the page
  return (
    <div className="rail-arrows">
      <button type="button" className="rail-arrow" aria-controls={trackId} aria-label={t("rail.prev")} aria-disabled={edges.start || undefined} onClick={() => !edges.start && page(-1)}>
        <Chevron back />
      </button>
      <button type="button" className="rail-arrow" aria-controls={trackId} aria-label={t("rail.next")} aria-disabled={edges.end || undefined} onClick={() => !edges.end && page(1)}>
        <Chevron />
      </button>
    </div>
  )
}
