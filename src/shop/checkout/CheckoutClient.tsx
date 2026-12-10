"use client"
// The checkout's browser half, on the /checkout page and in the checkout popup: the form with Papua New Guinea's provinces,
// started from the area chosen in the bag panel (or the details the shopper asked this browser to remember, saved.ts), the
// delivery option that goes with the province, the bag's promo code, and the move to the order page once the order is placed.
// The server's prices are the truth: after a promo code, or when placing finds the total moved, they are read again (the page
// with router.refresh, the popup with its own `reload`). The Server Action comes in as a prop (a test passes a fake). Once
// placed, the bag on screen is emptied at once: the server has already forgotten it.
import { useRouter } from "next/navigation"
import type { DeliveryArea } from "@/shop/bag/area"
import { useBagIfAny } from "@/shop/bag/BagProvider"
import type { LegalSlug } from "@/shop/pages/legal"
import { CheckoutForm } from "./CheckoutForm"
import { defaultsForArea, deliveryForProvince } from "./mapper"
import { pngAddressChoices } from "./png"
import { pngPhoneRules } from "./phone"
import { defaultsFromSaved, forgetDetails, saveDetails, useSavedDetails } from "./saved"
import type { CheckoutSummary, CheckoutValues, DeliveryOption, PlaceResult } from "./types"

type Props = {
  summary: CheckoutSummary
  options: DeliveryOption[]
  place: (values: CheckoutValues, seenTotalMinor: number) => Promise<PlaceResult>
  /** The area remembered from the bag panel. */
  area?: DeliveryArea | null
  /** The published legal pages. */
  legal?: LegalSlug[]
  /** The page (default) or the checkout popup. */
  layout?: "page" | "dialog"
  /** Reads the server's prices again; the page's router.refresh when left out. */
  reload?: () => void
  /** Told once the order is placed, before the move to the order page (the popup closes). */
  onPlaced?: () => void
}

export function CheckoutClient({ summary, options, place, area = null, legal, layout = "page", reload, onPlaced }: Props) {
  const router = useRouter()
  const bag = useBagIfAny()
  const saved = useSavedDetails()
  const refresh = reload ?? (() => router.refresh())
  const onSubmit = async (values: CheckoutValues, seenTotalMinor: number, remember?: boolean): Promise<PlaceResult> => {
    const result = await place(values, seenTotalMinor)
    if (result.ok) {
      if (remember) saveDetails(values)
      else forgetDetails()
      bag?.clear()
      onPlaced?.()
      router.push(`/order/${result.orderId}`)
    } else if (result.refresh) {
      refresh()
    }
    return result
  }
  const promo = bag
    ? {
        code: bag.bag.promoCode,
        onApply: async (code: string) => {
          const answer = await bag.applyPromo(code)
          if (answer.ok) refresh()
          return answer
        },
        onRemove: async () => {
          await bag.removePromo()
          refresh()
        },
      }
    : undefined
  return (
    <CheckoutForm
      // the saved details are known only in the browser: the form starts again with them once (before anything is typed)
      key={saved ? "saved" : "blank"}
      layout={layout}
      summary={summary}
      options={options}
      choices={pngAddressChoices()}
      rules={pngPhoneRules}
      defaults={defaultsFromSaved(saved, defaultsForArea(area))}
      remember={saved !== null}
      deliveryFor={deliveryForProvince}
      promo={promo}
      legal={legal}
      onSubmit={onSubmit}
    />
  )
}
