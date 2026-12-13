"use client"
// One polite live region for the whole shop (RULES 5: aria-live for bag updates). Mount <AnnouncerProvider> once around the
// page and <Announcer /> once inside it; any island then calls `useAnnounce()("Added Rice to your bag")`.
// The region is on the page, empty, from the start (a region that appears together with its words is not read). Each message
// clears the region, then writes after a short pause; a repeat of the last message gets a no-break space so it differs
// (VoiceOver skips an identical one even after clearing: the `skeleton` guide). Written straight to the DOM node, so an
// announcement does not re-render the page.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, type ReactNode, type RefObject } from "react"

type Announce = (text: string) => void
type Context = { region: RefObject<HTMLDivElement | null>; announce: Announce }

const AnnouncerContext = createContext<Context | null>(null)
/** Long enough for screen readers to notice the empty region, short enough to feel immediate. */
const PAUSE_MS = 100

export function AnnouncerProvider({ children }: { children: ReactNode }) {
  const region = useRef<HTMLDivElement | null>(null)
  const last = useRef("")
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const announce = useCallback<Announce>((text) => {
    const node = region.current
    if (!node) return
    clearTimeout(timer.current)
    node.textContent = ""
    const message = text === last.current ? `${text}\u00a0` : text
    last.current = message
    timer.current = setTimeout(() => {
      node.textContent = message
    }, PAUSE_MS)
  }, [])
  const value = useMemo(() => ({ region, announce }), [announce])
  return <AnnouncerContext.Provider value={value}>{children}</AnnouncerContext.Provider>
}

function useAnnouncerContext(): Context {
  const context = useContext(AnnouncerContext)
  if (!context) throw new Error("useAnnounce and <Announcer> need an <AnnouncerProvider> around them")
  return context
}

/** Returns a function that speaks a short message politely, after whatever the screen reader is saying now. */
export function useAnnounce(): Announce {
  return useAnnouncerContext().announce
}

/** The one live region. Visually hidden; mount it once, inside the provider. */
export function Announcer() {
  const { region } = useAnnouncerContext()
  return <div ref={region} role="status" aria-live="polite" aria-atomic="true" className="sr-only" />
}
