// An order the shop types in itself (Messenger, WhatsApp, phone). Only products and counts are sent: the server prices
// them, so the total shown here is a look ahead, without delivery.

import type { Schemas } from "../api"

type Item = Schemas["CounterItem"]
export type Line = { item: Item; quantity: number }
export type Form = {
  channel: "messenger" | "whatsapp" | "phone" | "other"
  name: string
  phone: string
  address: string
  place: "inside" | "outside"
  district: string
  note: string
  confirmed: boolean
  lines: Line[]
}

/** The most of one product in one order; the server refuses more. */
const MOST = 100

export const blank = (): Form => ({ channel: "messenger", name: "", phone: "", address: "", place: "inside", district: "", note: "", confirmed: true, lines: [] })

/** `available` missing: this product is not counted. */
const most = (item: Item) => Math.min(item.available ?? MOST, MOST)

export function setQuantity(lines: Line[], variant: string, quantity: number): Line[] {
  return lines.flatMap((line) => {
    if (line.item.variant_id !== variant) return [line]
    const kept = Math.min(quantity, most(line.item))
    return kept > 0 ? [{ ...line, quantity: kept }] : []
  })
}

/** One more of this product. */
export function addItem(lines: Line[], item: Item): Line[] {
  const had = lines.find((line) => line.item.variant_id === item.variant_id)
  if (had) return setQuantity(lines, item.variant_id, had.quantity + 1)
  return most(item) > 0 ? [...lines, { item, quantity: 1 }] : lines
}

export const itemsTotal = (lines: Line[]) => lines.reduce((sum, line) => sum + line.item.price_paisa * line.quantity, 0)

/** What still stops Save, or null. */
export function stillNeeded(form: Form) {
  if (form.lines.length === 0) return "Add at least one product"
  if (!form.name.trim()) return "Add the buyer's name"
  if (!form.phone.trim()) return "Add the mobile number"
  if (!form.address.trim()) return "Add the address"
  if (form.place === "outside" && !form.district.trim()) return "Add the district"
  return null
}

export function orderBody(form: Form, request: string): Schemas["TypedOrder"] {
  return {
    request_id: request,
    channel: form.channel,
    confirmed: form.confirmed,
    name: form.name.trim(),
    phone: form.phone.trim(),
    address: form.address.trim(),
    // the delivery charge depends on this name: Dhaka city has its own
    district: form.place === "inside" ? "National Capital District" : form.district.trim(),
    note: form.note.trim(),
    items: form.lines.map((line) => ({ variant_id: line.item.variant_id, quantity: line.quantity })),
  }
}
