"use client"
// The checkout popup (docs/checkout-flow.md): the bag panel's and /cart's "Checkout" opens the same checkout as the /checkout page
// (CheckoutClient, layout "dialog") in a Sheet over the page: the full screen on a phone, a tall centred box on a wide screen.
// It takes the drawer's place (BagUi: one dialog at a time). Closed by Esc, the back gesture or its close button, never by a
// click on the backdrop (dismiss="request"), and closing keeps the form mounted, so what was typed is still there when it opens
// again in this visit. Its data is read only when it opens (the load Server Action), every time it opens, because the bag may
// have changed; the form stays while it is read again. A failed first read offers the /checkout page. Once placed it closes,
// forgets the form, and CheckoutClient moves to the order page.
import { useCallback, useEffect, useRef, useState } from "react"
import { useBagUi } from "@/shop/bag/BagUi"
import { useDeliveryArea } from "@/shop/bag/DeliveryArea"
import { t } from "@/shop/i18n/t"
import type { LegalSlug } from "@/shop/pages/legal"
import { Alert } from "@/shop/ui/Alert"
import { Button } from "@/shop/ui/Button"
import { EmptyState } from "@/shop/ui/EmptyState"
import { Sheet } from "@/shop/ui/Sheet"
import { Spinner } from "@/shop/ui/Spinner"
import { CheckoutClient } from "./CheckoutClient"
import type { CheckoutLoad, CheckoutSummary, CheckoutValues, DeliveryOption, PlaceResult } from "./types"

export type { CheckoutLoad } from "./types"

type Props = {
  load: () => Promise<CheckoutLoad>
  place: (values: CheckoutValues, seenTotalMinor: number) => Promise<PlaceResult>
  /** The published legal pages. */
  legal?: LegalSlug[]
}

type View = { status: "idle" | "loading" | "failed" | "empty" } | { status: "ready"; summary: CheckoutSummary; options: DeliveryOption[] }

function useCheckoutLoad(load: Props["load"]) {
  const [view, setView] = useState<View>({ status: "idle" })
  // only the newest read counts (a quick close and reopen must not show an older answer)
  const latest = useRef(0)
  const read = useCallback(async () => {
    const ticket = ++latest.current
    setView((now) => (now.status === "ready" ? now : { status: "loading" }))
    let answer: CheckoutLoad
    try {
      answer = await load()
    } catch {
      answer = { ok: false, reason: "failed" }
    }
    if (ticket !== latest.current) return
    // a failed second read keeps the form: the server still checks the total before placing (service.place)
    setView((now) =>
      answer.ok ? { status: "ready", summary: answer.summary, options: answer.options } : answer.reason === "failed" && now.status === "ready" ? now : { status: answer.reason },
    )
  }, [load])
  const reset = useCallback(() => {
    latest.current++
    setView({ status: "idle" })
  }, [])
  return { view, read, reset }
}

export function CheckoutDialog({ load, place, legal }: Props) {
  const { checkoutOpen, closeCheckout } = useBagUi()
  const { area } = useDeliveryArea()
  const { view, read, reset } = useCheckoutLoad(load)

  useEffect(() => {
    if (checkoutOpen) void read()
  }, [checkoutOpen, read])

  const placed = () => {
    closeCheckout()
    reset()
  }

  return (
    <Sheet open={checkoutOpen} onClose={closeCheckout} side="tall" dismiss="request" title={t("checkout.title")} className="bg-surface">
      {view.status === "loading" ? (
        <p role="status" className="flex items-center justify-center gap-3 py-16 text-muted">
          <Spinner />
          {t("checkout.popup.loading")}
        </p>
      ) : view.status === "failed" ? (
        <Alert tone="error" title={t("checkout.popup.failed")}>
          <p>{t("checkout.popup.failed.text")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button href="/checkout">{t("checkout.popup.page")}</Button>
            <Button variant="secondary" onClick={() => void read()}>
              {t("checkout.popup.retry")}
            </Button>
          </div>
        </Alert>
      ) : view.status === "empty" ? (
        <EmptyState
          title={t("checkout.bagEmpty")}
          action={
            <Button href="/deals" icon="leaf">
              {t("bag.empty.action")}
            </Button>
          }
          className="mt-2 border-none"
        />
      ) : view.status === "ready" ? (
        <CheckoutClient layout="dialog" summary={view.summary} options={view.options} place={place} area={area} legal={legal} reload={() => void read()} onPlaced={placed} />
      ) : null}
    </Sheet>
  )
}
