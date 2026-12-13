import { describe, expect, it } from "vitest"
import { toTracked, trackBody, type StoreTracked } from "./track"

const raw: StoreTracked = {
  display_id: 1042, name: "Mere", city: "Lae", total: 45.5, currency_code: "pgk", cancelled: false,
  steps: [
    { key: "placed", label: "Order placed", at: "2026-12-09T01:00:00Z", done: true },
    { key: "confirmed", label: "Confirmed", at: null, done: false },
    { key: "shipped", label: "Handed to courier", at: null, done: false },
    { key: "delivered", label: "Delivered", at: null, done: false },
  ],
  courier: null,
  items: [{ title: "Rice 5kg", quantity: 2, thumbnail: "https://x/r.png" }, { title: "Oil", quantity: 1, thumbnail: null }],
}

describe("toTracked", () => {
  it("turns the API's answer into what the card shows: whole units to minor units, the number as text, thumbnails as pictures", () => {
    expect(toTracked(raw)).toEqual({
      number: "1042", firstName: "Mere", city: "Lae", totalMinor: 4550, currencyCode: "pgk", cancelled: false,
      steps: raw.steps, courier: null,
      items: [{ title: "Rice 5kg", quantity: 2, imageUrl: "https://x/r.png" }, { title: "Oil", quantity: 1, imageUrl: null }],
    })
  })

  it("carries the courier with its code and link when there is one", () => {
    const shipped = toTracked({ ...raw, courier: { name: "PNG Post", tracking_code: "AB1", tracking_url: "https://c/AB1", status: "in_transit" } })
    expect(shipped.courier).toEqual({ name: "PNG Post", trackingCode: "AB1", trackingUrl: "https://c/AB1" })
  })
})

describe("trackBody", () => {
  it("sends the number's digits and the phone in full international form", () => {
    expect(trackBody({ orderNumber: " #1042 ", phone: "7000 0000" })).toEqual({ order: "1042", phone: "+67570000000" })
  })

  it("is null when either is not usable", () => {
    expect(trackBody({ orderNumber: "abc", phone: "7000 0000" })).toBeNull()
    expect(trackBody({ orderNumber: "1042", phone: "12" })).toBeNull()
  })
})
