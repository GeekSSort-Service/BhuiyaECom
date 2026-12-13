// The shopper's details kept on their own browser, only when they ticked "Remember my details on this device" (RULES.md
// section 8: personal data serves the order; this copy never leaves the device, is never sent to the server or logged, and
// unticking the box at the next order deletes it). Name, phone and address only: not the rider's note, the SMS choice or
// the delivery option, which belong to one order. localStorage, read in the browser only; a broken or edited entry is ignored.
import { useEffect, useState } from "react"
import { deliveryForProvince } from "./mapper"
import { fieldMax, type CheckoutValues } from "./types"

export const SAVED_KEY = "bx_checkout_details"

const FIELDS = ["fullName", "phone", "address1", "area", "city", "province"] as const
export type SavedDetails = Pick<CheckoutValues, (typeof FIELDS)[number]>

const MAX: Record<(typeof FIELDS)[number], number> = { ...fieldMax, phone: 40 }

export function readSavedDetails(raw: string | null): SavedDetails | null {
  if (!raw) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== "object") return null
  const found = parsed as Record<string, unknown>
  const out: Partial<SavedDetails> = {}
  for (const field of FIELDS) {
    const value = found[field]
    if (typeof value !== "string" || value.length > MAX[field]) return null
    out[field] = value
  }
  return out as SavedDetails
}

// storage can be missing or refuse (a private window, a full disk): remembering is a convenience, so that is never an error
const storage = () => {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

export function saveDetails(values: CheckoutValues) {
  const kept = Object.fromEntries(FIELDS.map((field) => [field, values[field]]))
  try {
    storage()?.setItem(SAVED_KEY, JSON.stringify(kept))
  } catch {}
}

export function forgetDetails() {
  try {
    storage()?.removeItem(SAVED_KEY)
  } catch {}
}

/** The form's start: the saved details over the bag panel's area, with the delivery zone of the saved province. */
export function defaultsFromSaved(saved: SavedDetails | null, fromArea: Partial<CheckoutValues>): Partial<CheckoutValues> {
  if (!saved) return fromArea
  return { ...fromArea, ...saved, deliveryOptionId: deliveryForProvince(saved.province) ?? fromArea.deliveryOptionId }
}

/** The saved details as this form found them when it appeared (null in the server render; read once in the browser, so a
 * save at the end of this order does not restart the form under the shopper). */
export function useSavedDetails(): SavedDetails | null {
  const [saved, setSaved] = useState<SavedDetails | null>(null)
  useEffect(() => {
    try {
      setSaved(readSavedDetails(storage()?.getItem(SAVED_KEY) ?? null))
    } catch {}
  }, [])
  return saved
}
