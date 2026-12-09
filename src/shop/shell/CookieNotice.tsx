"use client"
// A one-time note about the browser storage the shop uses. Not a consent banner: the shop sets no tracking or advertising
// cookies, only what it needs to work (the bag, this note's own "seen" mark), so there is nothing to accept or refuse and
// one "OK" is enough. "Seen" is kept in localStorage (`bx_notice`); with storage blocked it closes for this visit and
// shows again next time. Not a dialog: it does not take the focus or block the page; it is a labelled region at the foot.
import { useState, useSyncExternalStore } from "react"
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"

export const NOTICE_KEY = "bx_notice"

const seenBefore = () => {
  try {
    return window.localStorage.getItem(NOTICE_KEY) === "1"
  } catch {
    return false
  }
}
const noSubscription = () => () => {}

/** The note itself, without the fixed placement (the gallery shows it in place). */
export function NoticeCard({ onOk, className }: { onOk: () => void; className?: string }) {
  return (
    <section
      aria-label={t("shell.notice.label")}
      className={cn("flex items-center gap-3 rounded-xl border border-line bg-card p-3 ps-4 text-ink shadow-overlay forced-colors:border-[CanvasText]", className)}
    >
      <span aria-hidden="true" className="hidden size-9 shrink-0 place-items-center rounded-full bg-brand-tint text-brand-deep sm:grid">
        <Icon name="info" size={20} />
      </span>
      <p className="min-w-0 flex-1 text-[0.8125rem] leading-snug">{t("shell.notice.text")}</p>
      <Button size="sm" onClick={onOk} className="shrink-0 px-5">
        {t("shell.notice.ok")}
      </Button>
    </section>
  )
}

export function CookieNotice() {
  // the server and the first client render say "seen" (nothing), then the browser's answer: no flash for a returning shopper
  const seen = useSyncExternalStore(noSubscription, seenBefore, () => true)
  const [closed, setClosed] = useState(false)
  if (seen || closed) return null
  const ok = () => {
    try {
      window.localStorage.setItem(NOTICE_KEY, "1")
    } catch {
      // blocked storage: closed for this visit only
    }
    setClosed(true)
  }
  return <NoticeCard onOk={ok} className="fixed inset-x-3 bottom-(--fab-bottom) z-40 md:inset-x-auto md:start-6 md:max-w-md" />
}
