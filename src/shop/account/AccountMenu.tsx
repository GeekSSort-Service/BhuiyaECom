"use client"
// What the header's account popover (or the account page on a phone) holds. Signed out: one line and "Sign in". Signed in: who
// (the number masked by the server, never whole), the account pages as links (the current one marked aria-current), and
// "Sign out", a button because it changes something (the caller's action; busy while it runs, an alert if it failed).
// The popover itself is the caller's; this is only its content.
import { useState } from "react"
import { t } from "@/shop/i18n/t"
import { Alert } from "@/shop/ui/Alert"
import { Button } from "@/shop/ui/Button"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import type { AccountState } from "./types"

type Props = {
  account: AccountState
  signInHref: string
  ordersHref: string
  addressesHref: string
  /** The account page the shopper is on, if any. */
  current?: "orders" | "addresses"
  onSignOut: () => void | Promise<void>
  className?: string
}

const link =
  "flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-[0.9375rem] font-semibold text-ink no-underline " +
  "hover:bg-brand-tint hover:text-brand-deep aria-[current=page]:bg-brand-tint aria-[current=page]:text-brand-deep"

export function AccountMenu({ account, signInHref, ordersHref, addressesHref, current, onSignOut, className }: Props) {
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(0)

  if (account.kind === "signedOut") {
    return (
      <div className={cn("grid gap-3 p-1", className)}>
        <p className="text-[0.9375rem] text-pretty text-muted">{t("account.menu.signedOut")}</p>
        <Button href={signInHref} full>
          {t("account.menu.signIn")}
        </Button>
      </div>
    )
  }

  const signOut = async () => {
    if (pending) return
    setPending(true)
    try {
      await onSignOut()
      setFailed(0)
    } catch {
      setFailed((n) => n + 1)
    }
    setPending(false)
  }

  return (
    <nav aria-label={t("account.menu.label")} className={cn("grid gap-2 p-1", className)}>
      <p className="px-3 text-sm font-semibold text-ink tabular-nums">{t("account.menu.signedInAs", { phone: account.phoneMasked })}</p>
      <ul className="grid gap-0.5 border-y border-line py-2">
        <li>
          <a href={ordersHref} aria-current={current === "orders" ? "page" : undefined} className={link}>
            {t("account.menu.orders")}
            <Icon name="chevron-right" size={18} />
          </a>
        </li>
        <li>
          <a href={addressesHref} aria-current={current === "addresses" ? "page" : undefined} className={link}>
            {t("account.menu.addresses")}
            <Icon name="chevron-right" size={18} />
          </a>
        </li>
      </ul>
      <Button variant="secondary" pending={pending} onClick={signOut} full>
        {t("account.menu.signOut")}
      </Button>
      {failed > 0 ? (
        <Alert key={failed} tone="error">
          {t("account.menu.signOutFailed")}
        </Alert>
      ) : null}
    </nav>
  )
}
