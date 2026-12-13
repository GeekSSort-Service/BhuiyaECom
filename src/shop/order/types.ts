// What the order components take: plain data the lead's mapper makes from the store API (orders/{id} and the tracking
// answer). Money in integer minor units with its currency code; times as ISO strings, shown in the shop's time zone, which
// the page passes in (RULES 3.9: never a literal).
import type { PaymentMethod, SummaryLine, SummaryTotals } from "@/shop/checkout/types"

/** The stage the shopper sees. The API's "pending" plus kc_confirmation/kc_courier map onto these. */
export type OrderStatus = "placed" | "confirmed" | "on_the_way" | "delivered" | "cancelled"

/** The delivery address as written on the order. Empty parts are left out when shown. */
export type AddressView = { fullName: string; address1: string; area: string; city: string; province: string; note: string }

export type OrderView = {
  id: string
  /** The number the shopper quotes ("1042"; display_id), without "#". */
  number: string
  status: OrderStatus
  placedAt: string
  /** For "Thank you, Mere"; empty = "Thank you for your order". */
  firstName: string
  lines: SummaryLine[]
  totals: SummaryTotals
  address: AddressView
  deliveryLabel: string
  payment: PaymentMethod
  /** The number we will call, masked by the server ("•••• 0042"); null = say "you". Never the full number. */
  phoneMasked: string | null
}

/** One step of an order's progress (the tracking answer's steps). `at` = when it happened, null until then. */
export type TimelineStep = { key: string; label: string; at: string | null; done: boolean }

/** The tracking answer: no phone and no street address in it (the API leaves them out), only the first name and the town. */
export type TrackedOrder = {
  number: string
  firstName: string
  city: string
  totalMinor: number
  currencyCode: string
  cancelled: boolean
  steps: TimelineStep[]
  items: { title: string; quantity: number; imageUrl: string | null }[]
  courier: { name: string; trackingCode: string | null; trackingUrl: string | null } | null
}

export type TrackQuery = { orderNumber: string; phone: string }

/**
 * What a tracking search answers. `notFound` covers a wrong number AND a wrong phone: the screen says the same words for both,
 * so nobody can find out which orders exist.
 */
export type TrackResult =
  | { kind: "found"; order: TrackedOrder }
  | { kind: "notFound" }
  | { kind: "rateLimited" }
  | { kind: "error"; message?: string }
