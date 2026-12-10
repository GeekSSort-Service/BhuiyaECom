"use client"
// The shopper's saved addresses as cards: the name, the address (empty parts left out), the note, and "Default" in words on the
// default one. "Make default" (not on the default) and "Remove" are the caller's actions; each button names its address for a
// screen reader, is busy while its action runs, and a polite line says what happened. After a removal the focus goes to the
// list (the pressed button is gone). Failed: an alert. None: an empty state.
import { useRef, useState } from "react"
import { t } from "@/shop/i18n/t"
import { Alert } from "@/shop/ui/Alert"
import { Badge } from "@/shop/ui/Badge"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { EmptyState } from "@/shop/ui/EmptyState"
import type { ActionResult, SavedAddress } from "./types"

type Props = {
  addresses: SavedAddress[]
  onRemove: (id: string) => Promise<ActionResult>
  onMakeDefault: (id: string) => Promise<ActionResult>
  className?: string
}

type Busy = { id: string; action: "remove" | "default" } | null

export function AddressList({ addresses, onRemove, onMakeDefault, className }: Props) {
  const [busy, setBusy] = useState<Busy>(null)
  const [news, setNews] = useState("")
  const [failed, setFailed] = useState<{ n: number; message?: string } | null>(null)
  const listRef = useRef<HTMLUListElement>(null)

  const run = async (address: SavedAddress, action: "remove" | "default") => {
    if (busy) return
    setBusy({ id: address.id, action })
    setNews("")
    let answer: ActionResult
    try {
      answer = await (action === "remove" ? onRemove : onMakeDefault)(address.id)
    } catch {
      answer = { kind: "error" }
    }
    setBusy(null)
    if (answer.kind === "error") {
      const message = answer.message
      setFailed((now) => ({ n: (now?.n ?? 0) + 1, message }))
      return
    }
    setFailed(null)
    setNews(t(action === "remove" ? "account.addresses.removed" : "account.addresses.defaultSet"))
    if (action === "remove") listRef.current?.focus()
  }

  const status = (
    <p role="status" className="text-[0.9375rem] font-semibold text-ink empty:sr-only">
      {news}
    </p>
  )

  if (addresses.length === 0) {
    return (
      <div className={cn("grid gap-3", className)}>
        {status}
        <EmptyState title={t("account.addresses.empty")} text={t("account.addresses.empty.text")} />
      </div>
    )
  }

  return (
    <div className={cn("grid gap-3", className)}>
      {status}
      {failed ? (
        <Alert key={failed.n} tone="error">
          {failed.message ?? t("account.addresses.failed")}
        </Alert>
      ) : null}
      <ul ref={listRef} tabIndex={-1} aria-label={t("account.addresses.label")} className="grid gap-3 rounded-xl outline-offset-4 sm:grid-cols-2">
        {addresses.map((address) => {
          const whose = t("account.addresses.for", { name: address.fullName, area: address.area || address.city })
          const lines = [address.address1, address.area, address.city, address.province].filter((part) => part.trim() !== "")
          return (
            <li
              key={address.id}
              className={cn("grid content-between gap-4 rounded-xl border bg-card p-4 shadow-card sm:p-5", address.isDefault ? "border-brand-strong" : "border-line")}
            >
              <div className="grid gap-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-ink">
                    {address.fullName}
                  </span>
                  {address.isDefault ? <Badge tone="neutral">{t("account.addresses.default")}</Badge> : null}
                </p>
                <address className="text-[0.9375rem] leading-normal text-ink not-italic">{lines.join(", ")}</address>
                {address.note.trim() ? <p className="text-sm text-muted">{address.note}</p> : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {address.isDefault ? null : (
                  <Button
                    variant="secondary"
                    size="sm"
                    pending={busy?.id === address.id && busy.action === "default"}
                    onClick={() => run(address, "default")}
                  >
                    {t("account.addresses.makeDefault")}
                    {" "}
                  <span className="sr-only">{whose}</span>
                  </Button>
                )}
                <Button variant="quiet" size="sm" pending={busy?.id === address.id && busy.action === "remove"} onClick={() => run(address, "remove")}>
                  {t("account.addresses.remove")}
                  {" "}
                  <span className="sr-only">{whose}</span>
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
