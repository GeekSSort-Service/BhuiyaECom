"use client"
// Live wrappers for the checkout and tracking forms in the gallery: they need callbacks, which a server page cannot pass. The
// callbacks wait a moment and answer with sample results; nothing is sent anywhere. Dev only.
import { CheckoutForm } from "@/shop/checkout/CheckoutForm"
import { pngPhoneRules } from "@/shop/checkout/phone"
import type { CheckoutValues, PlaceResult } from "@/shop/checkout/types"
import { validateCheckout } from "@/shop/checkout/validate"
import { formValues } from "@/shop/checkout/values"
import { TrackOrderForm } from "@/shop/order/TrackOrderForm"
import type { TrackResult } from "@/shop/order/types"
import { addressChoices, checkoutSummary, deliveryOptions, trackedOrder } from "@/shop/testing/checkout"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const filled: Partial<CheckoutValues> = { fullName: "Mere Kila", phone: "7000 0000", address1: "Lot 5, Section 12", area: "Boroko", city: "Port Moresby", province: "National Capital District", deliveryOptionId: "standard" }

export type CheckoutDemoState = "idle" | "errors" | "placing" | "serverError"

export function CheckoutDemo({ state }: { state: CheckoutDemoState }) {
  const summary = checkoutSummary("pgk", { deliveryMinor: null, totalMinor: 3400 })
  const choices = addressChoices()
  const context = { rules: pngPhoneRules, provinceRequired: true, cityIsChoice: false, deliveryRequired: true }
  const onSubmit = async (): Promise<PlaceResult> => {
    await wait(1500)
    return { ok: false, message: "Sample: the gallery does not place orders." }
  }
  return (
    <CheckoutForm
      summary={summary}
      options={deliveryOptions}
      choices={choices}
      rules={pngPhoneRules}
      onSubmit={onSubmit}
      defaults={state === "idle" ? undefined : state === "errors" ? { phone: "7000" } : filled}
      initialErrors={state === "errors" ? validateCheckout({ ...formValues(new FormData()), phone: "7000" }, context) : undefined}
      initialMessage={state === "serverError" ? "Sorry, an item in your bag is out of stock." : undefined}
      pending={state === "placing"}
    />
  )
}

export function TrackDemo({ result }: { result?: "found" | "cancelled" | "notFound" | "rateLimited" }) {
  const initial: TrackResult | undefined =
    result === "found"
      ? { kind: "found", order: trackedOrder({ courier: { name: "Sample riders", trackingCode: "SR-1042", trackingUrl: null } }) }
      : result === "cancelled"
        ? { kind: "found", order: trackedOrder({ cancelled: true }) }
        : result
          ? { kind: result }
          : undefined
  const onSubmit = async (): Promise<TrackResult> => {
    await wait(800)
    return { kind: "notFound" }
  }
  return (
    <TrackOrderForm
      rules={pngPhoneRules}
      timeZone="Pacific/Port_Moresby"
      onSubmit={onSubmit}
      initialResult={initial}
      defaults={result ? { orderNumber: "1042", phone: "7000 0000" } : undefined}
    />
  )
}
