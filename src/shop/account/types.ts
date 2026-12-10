// What the account components take and what their callbacks answer. The accounts API and the text-message provider do not exist
// yet: the lead's Server Actions will map the API's answers onto these. Phones go out in the one stored form ("+67570000000").
import type { AddressView, OrderStatus } from "@/shop/order/types"

/** Asking for a code. `resendInSeconds` = how long the server wants the shopper to wait before asking again. */
export type RequestCodeResult =
  | { kind: "sent"; resendInSeconds: number }
  | { kind: "rateLimited" }
  | { kind: "error"; message?: string }

/** Checking a code. `rateLimited` = too many wrong codes (or codes asked for): wait, then ask for a new one. */
export type VerifyResult = { kind: "ok" } | { kind: "wrongCode" } | { kind: "rateLimited" } | { kind: "error"; message?: string }

/** Who is signed in, as the header knows it. The number comes masked by the server ("•••• 0042"), never whole. */
export type AccountState = { kind: "signedOut" } | { kind: "signedIn"; phoneMasked: string }

/** One past order in the list. Money in integer minor units with its currency code; time as an ISO string. */
export type OrderSummary = {
  id: string
  /** The number the shopper quotes ("1042"), without "#". */
  number: string
  placedAt: string
  status: OrderStatus
  totalMinor: number
  currencyCode: string
}

/** What the list shows while it waits, when it failed, and when it has the orders. */
export type OrdersView = { kind: "loading" } | { kind: "error" } | { kind: "ready"; orders: OrderSummary[] }

export type SavedAddress = AddressView & { id: string; isDefault: boolean }

/** What a change to the saved addresses answers. */
export type ActionResult = { kind: "ok" } | { kind: "error"; message?: string }
