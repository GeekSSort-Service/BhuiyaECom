// The tracking answer (POST /store/kc/track) as the card shows it, and what to send to ask for it. Pure: nothing here calls the API.
import { pngPhoneRules, toE164 } from "@/shop/checkout/phone"
import { toMinor } from "@/shop/money/money"
import type { TimelineStep, TrackedOrder, TrackQuery } from "./types"

export type StoreTracked = {
  display_id: number
  name: string
  city: string
  /** Whole units, like every amount of the store API. */
  total: number
  currency_code: string
  cancelled: boolean
  steps: TimelineStep[]
  courier: { name: string; tracking_code: string | null; tracking_url: string | null; status: string } | null
  items: Array<{ title: string; quantity: number; thumbnail: string | null }>
}

export function toTracked(raw: StoreTracked): TrackedOrder {
  return {
    number: String(raw.display_id),
    firstName: raw.name,
    city: raw.city,
    totalMinor: toMinor(raw.total),
    currencyCode: raw.currency_code,
    cancelled: raw.cancelled,
    steps: raw.steps,
    courier: raw.courier ? { name: raw.courier.name, trackingCode: raw.courier.tracking_code, trackingUrl: raw.courier.tracking_url } : null,
    items: raw.items.map((i) => ({ title: i.title, quantity: i.quantity, imageUrl: i.thumbnail })),
  }
}

/** The request body, or null when the number is not digits or the phone is not a number of this country (nothing to ask the API). */
export function trackBody(query: TrackQuery): { order: string; phone: string } | null {
  const order = /^#?\s*(\d{1,10})$/.exec(query.orderNumber.trim())?.[1]
  const phone = toE164(query.phone, pngPhoneRules)
  return order && phone ? { order, phone } : null
}
