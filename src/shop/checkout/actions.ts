"use server"

import { checkoutService } from "./service"
import { fieldMax, type CheckoutLoad, type CheckoutValues, type PlaceResult } from "./types"

// A Server Action is a public endpoint: the browser can send anything. Every field is checked for type and length here, then the
// service checks the shopper's words again (the same checks the form makes) before the server's own. Who may call them: anyone
// (public); each reads or places only the bag of the browser that calls it (its own bag cookie).

const text = (value: unknown, max: number): string | null => (typeof value === "string" && value.length <= max ? value.trim() : null)

function read(input: unknown): CheckoutValues | null {
  if (!input || typeof input !== "object") return null
  const v = input as Record<string, unknown>
  const fullName = text(v.fullName, fieldMax.fullName + 50)
  const phone = text(v.phone, 40)
  const address1 = text(v.address1, fieldMax.address1 + 50)
  const area = text(v.area, fieldMax.area + 50)
  const city = text(v.city, fieldMax.city + 50)
  const province = text(v.province, fieldMax.province + 50)
  const note = text(v.note, fieldMax.note + 50)
  const countryCode = text(v.countryCode, 2)
  const deliveryOptionId = text(v.deliveryOptionId, 40)
  const paymentMethodId = text(v.paymentMethodId, 20)
  if (typeof v.smsOk !== "boolean") return null
  if ([fullName, phone, address1, area, city, province, note, countryCode, deliveryOptionId, paymentMethodId].some((x) => x === null)) return null
  return { fullName, phone, smsOk: v.smsOk, address1, area, city, province, note, countryCode, deliveryOptionId, paymentMethodId } as CheckoutValues
}

const MOST_MINOR = 1e12

/** The total the shopper saw, in minor units: only compared with the server's (service.place), never charged. */
const seenTotal = (value: unknown): number | undefined | null =>
  value === undefined ? undefined : Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MOST_MINOR ? (value as number) : null

export async function placeOrderAction(input: unknown, seen?: unknown): Promise<PlaceResult> {
  const values = read(input)
  const seenTotalMinor = seenTotal(seen)
  if (!values || seenTotalMinor === null) return { ok: false, message: "That request was not understood. Please check your details and try again." }
  return (await checkoutService()).place(values, seenTotalMinor)
}

/** The checkout popup's data, read when it opens: the same as the /checkout page reads. A failure says only that it failed. */
export async function loadCheckoutAction(): Promise<CheckoutLoad> {
  try {
    const loaded = await (await checkoutService()).load()
    return loaded ? { ok: true, ...loaded } : { ok: false, reason: "empty" }
  } catch (error) {
    // the page version would reach error.tsx and its log; here the popup offers the page instead, so the cause is logged here
    console.error("checkout popup: the bag could not be read", error instanceof Error ? error.message : error)
    return { ok: false, reason: "failed" }
  }
}
