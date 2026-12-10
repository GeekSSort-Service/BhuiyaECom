"use server"

import { checkoutService } from "./service"
import { fieldMax, type CheckoutValues, type PlaceResult } from "./types"

// A Server Action is a public endpoint: the browser can send anything. Every field is checked for type and length here, then the
// service checks the shopper's words again (the same checks the form makes) before the server's own.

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

export async function placeOrderAction(input: unknown): Promise<PlaceResult> {
  const values = read(input)
  if (!values) return { ok: false, message: "That request was not understood. Please check your details and try again." }
  return (await checkoutService()).place(values)
}
