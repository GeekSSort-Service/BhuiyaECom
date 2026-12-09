// What the order screens say about an order.

import type { Schemas } from "../api"
import { orderCode } from "../components/ui/barcode"
import { when, words } from "../lang"

const t = words("orders")

export const STATUS: Record<string, [string, "good" | "warn" | "bad" | "plain"]> = {
  pending: ["Waiting for the call", "warn"],
  confirmed: ["Confirmed", "good"],
  booked: ["Booked", "plain"],
  in_transit: ["On the way", "plain"],
  delivered: ["Delivered", "good"],
  returned: ["Returned", "bad"],
  cancelled: ["Cancelled", "bad"],
}

export const STEPS = ["Placed", "Confirmed", "With courier", "Delivered"]

/** A status in the screen's language; an unknown one as the server wrote it. */
export const statusWords = (status: string): string => {
  const known = STATUS[status]
  return known ? t(known[0]) : status
}

export const who = (order: Pick<Schemas["Order"], "first_name" | "last_name">) => `${order.first_name} ${order.last_name}`.trim()

export const CALL_RESULT: Record<string, string> = { no_answer: "No answer", call_later: "Call later" }

/** What the calls so far came to, for a waiting order: the last one, and how many there were. */
export function callLine(calls: Schemas["OrderCall"][], now: Date = new Date()): string | null {
  const last = calls[calls.length - 1]
  if (!last) return null
  const said = [t(CALL_RESULT[last.outcome] ?? last.outcome), last.note, ago(last.created_at, now)]
  if (calls.length > 1) said.push(t("{n} calls", { n: calls.length }))
  return said.filter(Boolean).join(" · ")
}

export function ago(at: string, now: Date = new Date()): string {
  const minutes = Math.floor((now.getTime() - new Date(at).getTime()) / 60_000)
  if (minutes < 1) return t("just now")
  if (minutes < 60) return t.count(minutes, "{n} minute ago", "{n} minutes ago")
  if (minutes < 60 * 24) return t.count(Math.floor(minutes / 60), "{n} hour ago", "{n} hours ago")
  if (minutes < 60 * 24 * 7) return t.count(Math.floor(minutes / (60 * 24)), "{n} day ago", "{n} days ago")
  return when(at, { day: "numeric", month: "short" })
}

export type Step = "done" | "now" | "later"

export function steps(status: string): Step[] {
  const reached: Record<string, number> = { pending: 1, confirmed: 2, booked: 3, in_transit: 3, delivered: 4, returned: 3 }
  const done = reached[status]
  if (done === undefined) return ["done", "later", "later", "later"]
  return STEPS.map((_, i) => (i < done ? "done" : i === done ? "now" : "later"))
}

export function whatNow(status: string, firstName: string): string {
  if (status === "pending") return t("Call {name} to confirm", { name: firstName })
  const said: Record<string, string> = {
    confirmed: "Confirmed. Pack it for delivery.",
    booked: "Booked. Hand the parcel to the courier.",
    in_transit: "The parcel is on its way.",
    delivered: "Delivered. All done.",
    returned: "The parcel came back.",
    cancelled: "Cancelled. The goods are back on the shelf.",
  }
  const found = said[status]
  return found ? t(found) : status
}

/** The list comes newest first; the customer who has waited longest is called first. */
export function nextToConfirm(waiting: { id: string }[], current: string): string | null {
  return [...waiting].reverse().find((order) => order.id !== current)?.id ?? null
}

/** Copies text, also where the clipboard is not offered (a phone on plain http). */
export async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const box = document.createElement("textarea")
    box.value = text
    box.setAttribute("readonly", "")
    box.style.cssText = "position:fixed;opacity:0"
    document.body.append(box)
    box.select()
    const done = document.execCommand("copy")
    box.remove()
    return done
  }
}

/** "CarryBee · Picked", or the status in words when the courier has said nothing yet. */
export function courierLine(parcel: Pick<Schemas["OrderParcel"], "label" | "courier_status" | "state" | "placeholder">): string {
  // the courier's own status word stays as the courier wrote it
  const said = parcel.courier_status || (parcel.state === "booking" ? t("being booked") : t("booked"))
  return t(parcel.placeholder ? "{courier} · {status} (test)" : "{courier} · {status}", { courier: parcel.label, status: said })
}

/** The code under the delivery label's barcode: the courier's tracking code for a real parcel, else the order's. */
export function labelCode(order: Pick<Schemas["Order"], "number" | "shipment">): string {
  const parcel = order.shipment
  return parcel?.tracking_code && !parcel.placeholder ? parcel.tracking_code : orderCode(order.number)
}

export type Tone = "plain" | "warn" | "bad"

const HOUR = 3_600_000

/** How late the call is for an order still waiting for it: amber from 6 hours, red from a day (as the old desk did). */
export function waitTone(status: string, at: string, now: Date = new Date()): Tone {
  if (status !== "pending") return "plain"
  const hours = (now.getTime() - new Date(at).getTime()) / HOUR
  return hours >= 24 ? "bad" : hours >= 6 ? "warn" : "plain"
}

/** What this mobile number did before, in one plain sentence; red only when the server says it matters. */
export function riskLine(risk: Schemas["OrderRisk"]): { text: string; tone: Tone } {
  if (risk.earlier <= 0) return { text: t("First order from this number"), tone: "plain" }
  if (risk.refused <= 0) return { text: t.count(risk.earlier, "{n} earlier order from this number, none cancelled or returned", "{n} earlier orders from this number, none cancelled or returned"), tone: "plain" }
  return { text: t("This number cancelled or returned {n} of {all} earlier orders", { n: risk.refused, all: risk.earlier }), tone: risk.level === "high" ? "bad" : "warn" }
}

const PARCELS: Record<string, string> = { low: "1 to 5 parcels", medium: "6 to 20 parcels", high: "21 to 200 parcels", very_high: "over 200 parcels" }
/** What can be done about a delivery charge paid in advance; the shop checks the same on its side. */
export function advanceChoices(order: { status: string; delivery_paisa: number; advance?: unknown }): { take: boolean; remove: boolean } {
  const before = order.status === "pending" || order.status === "confirmed"
  return {
    take: !order.advance && before && order.delivery_paisa > 0,
    remove: !!order.advance && (before || order.status === "returned" || order.status === "cancelled"),
  }
}

/** Below this share delivered, the number is worth a second thought. */
const MOSTLY_DELIVERED = 70

/** What Steadfast knows of the number, in one line. It advises; the shop decides. */
export function historyLine(found: Schemas["CourierHistory"]): { text: string; tone: Tone } {
  const delivered = found.delivered_percent
  const said =
    delivered == null
      ? [t("No finished parcel with Steadfast yet")]
      : [t("{delivered}% delivered, {cancelled}% cancelled", { delivered, cancelled: found.cancelled_percent ?? 0 }), PARCELS[found.volume] ? t(PARCELS[found.volume]!) : ""]
  if (found.reports > 0) said.push(t("fraud reports: {n}", { n: found.reports }))
  const doubtful = found.reports > 0 || (delivered != null && delivered < MOSTLY_DELIVERED)
  return { text: said.filter(Boolean).join(" · "), tone: doubtful ? "bad" : "plain" }
}

/** What the server said the customer hears about this step, to add to the toast; empty when there is nothing to say. */
export function smsSaid(sms: string): string {
  if (sms === "queued") return t("The customer will get an SMS.")
  if (sms === "not_connected") return t("No SMS sent: SMS is not connected.")
  return ""
}

/** The toast after an action: what happened, then what the customer hears. */
export const withSms = (said: string, sms: string) => [said, smsSaid(sms)].filter(Boolean).join(" · ")
