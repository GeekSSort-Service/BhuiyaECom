"use client"
// The confirmation's two small client islands. Copy (the copy-button guide): one function writes with the Async Clipboard
// API; the message bubble beside the button is the live region (role="status", outside the button), says "Copied" or that it
// failed, and empties after 2 s; the button is never disabled (copying twice is harmless) and its icon turns into a tick.
// Print: the browser's own dialog; the confirmation hides its buttons and shadows when printed.
import { useEffect, useRef, useState } from "react"
import { Mark } from "@/shop/checkout/marks"
import { t } from "@/shop/i18n/t"
import { Button } from "@/shop/ui/Button"
import { Icon } from "@/shop/ui/Icon"

export function CopyButton({ text, what = t("order.copy.what") }: { text: string; what?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle")
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const copy = async () => {
    clearTimeout(timer.current)
    let ok = true
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      ok = false
    }
    setState(ok ? "copied" : "failed")
    timer.current = setTimeout(() => setState("idle"), 2000)
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 print:hidden">
      <button
        type="button"
        onClick={copy}
        data-copied={state === "copied" || undefined}
        className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-pill border border-line-strong bg-card px-3.5 text-sm font-bold text-ink transition-colors duration-120 hover:border-brand-deep hover:bg-brand-tint hover:text-brand-deep"
      >
        {state === "copied" ? <Icon name="check" size={18} /> : <Mark name="copy" size={18} />}
        <span>
          {t("order.copy")} <span className="sr-only">{what}</span>
        </span>
      </button>
      <span role="status" className="text-sm font-semibold text-fresh-deep data-[failed]:text-sale" data-failed={state === "failed" || undefined}>
        {state === "copied" ? t("order.copied") : state === "failed" ? t("order.copyFailed") : ""}
      </span>
    </span>
  )
}

export function PrintButton() {
  return (
    <Button variant="secondary" size="sm" onClick={() => window.print()} className="print:hidden">
      <span className="inline-flex items-center gap-1.5">
        <Mark name="print" size={16} />
        {t("order.print")}
      </span>
    </Button>
  )
}
