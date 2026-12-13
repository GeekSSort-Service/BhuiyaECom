"use client"
// A round "Back to top" button at the bottom end, once the shopper is well down a long page (the scroll-position-aware
// elements guide; scroll-state queries are Chrome-only, so a light scroll listener decides). Out of sight it is inert, so it
// is not a hidden Tab stop. A press scrolls up (smoothly only when motion is allowed) and moves the focus to the page's
// start (the skip link's target, `#content`), so a keyboard continues from the top instead of from the foot of the page.
// It sits above FloatingHelp and the phone's bottom bar (--fab-bottom, tokens.css).
import { useEffect, useState } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { ShellIcon } from "./ShellIcon"

/** How far down (px) before it shows: about a phone screen and a half. */
export const SHOW_AFTER_PX = 1200

/** Up to the top (smoothly only when motion is allowed), and the focus to the page's start so the keyboard goes on from there. */
export function scrollToTop(targetId = "content") {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  window.scrollTo({ top: 0, behavior: calm ? "instant" : "smooth" })
  const target = document.getElementById(targetId) ?? document.querySelector("main")
  if (!target) return
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1")
  // no scroll from the focus: the smooth scroll above is already on its way
  target.focus({ preventScroll: true })
}

type Props = { targetId?: string; className?: string }

export function BackToTop({ targetId = "content", className }: Props) {
  const [shown, setShown] = useState(false)
  useEffect(() => {
    let frame = 0
    const check = () => {
      frame = 0
      setShown(window.scrollY > SHOW_AFTER_PX)
    }
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check)
    }
    check()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", onScroll)
    }
  }, [])

  return (
    <div
      inert={!shown}
      className={cn(
        "fixed end-4 bottom-[calc(var(--fab-bottom)+4.25rem)] z-20 transition-[opacity,translate] duration-200 ease-out-soft md:end-6",
        shown ? "opacity-100" : "pointer-events-none opacity-0 motion-safe:translate-y-3",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => scrollToTop(targetId)}
        aria-label={t("shell.toTop")}
        className="grid size-12 cursor-pointer place-items-center rounded-md border border-line bg-card text-ink shadow-raised transition-colors duration-120 hover:border-brand-deep hover:text-brand-deep motion-safe:active:scale-92 forced-colors:border-[ButtonText]"
      >
        <ShellIcon name="arrow-up" size={22} />
      </button>
    </div>
  )
}
