import { describe, expect, it } from "vitest"
import { advanceChoices, ago, callLine, courierLine, historyLine, labelCode, nextToConfirm, riskLine, smsSaid, steps, waitTone, whatNow, withSms } from "./order"

const now = new Date("2026-11-29T12:00:00Z")

describe("how long ago an order came", () => {
  it("in words a person would use", () => {
    expect(ago("2026-11-29T11:59:40Z", now)).toBe("just now")
    expect(ago("2026-11-29T11:48:00Z", now)).toBe("12 minutes ago")
    expect(ago("2026-11-29T11:00:00Z", now)).toBe("1 hour ago")
    expect(ago("2026-11-29T07:00:00Z", now)).toBe("5 hours ago")
    expect(ago("2026-11-28T06:00:00Z", now)).toBe("1 day ago")
    // older than a week: the date
    expect(ago("2026-11-10T06:00:00Z", now)).toBe("10 Nov")
  })
})

describe("where an order stands", () => {
  it("as the four steps of its way", () => {
    expect(steps("pending")).toEqual(["done", "now", "later", "later"])
    expect(steps("confirmed")).toEqual(["done", "done", "now", "later"])
    expect(steps("in_transit")).toEqual(["done", "done", "done", "now"])
    // booked is with the courier already
    expect(steps("booked")).toEqual(["done", "done", "done", "now"])
    expect(steps("delivered")).toEqual(["done", "done", "done", "done"])
    // a cancelled order goes nowhere
    expect(steps("cancelled")).toEqual(["done", "later", "later", "later"])
  })

  it("and in one sentence", () => {
    expect(whatNow("pending", "Nasrin")).toBe("Call Nasrin to confirm")
    expect(whatNow("confirmed", "Nasrin")).toBe("Confirmed. Pack it for delivery.")
    expect(whatNow("cancelled", "Nasrin")).toBe("Cancelled. The goods are back on the shelf.")
  })
})

describe("the next order waiting for a call", () => {
  it("is the oldest one waiting, other than this one", () => {
    const list = [{ id: "c" }, { id: "b" }, { id: "a" }]
    expect(nextToConfirm(list, "x")).toBe("a")
    expect(nextToConfirm(list, "a")).toBe("b")
    expect(nextToConfirm([{ id: "a" }], "a")).toBeNull()
    expect(nextToConfirm([], "a")).toBeNull()
  })
})

describe("the courier line on the desk", () => {
  it("names the courier and its last word", () => {
    expect(courierLine({ label: "CarryBee", courier_status: "Picked", state: "booked", placeholder: false })).toBe("CarryBee · Picked")
    expect(courierLine({ label: "CarryBee", courier_status: "", state: "booked", placeholder: true })).toBe("CarryBee · booked (test)")
    expect(courierLine({ label: "Sample Express", courier_status: "", state: "booking", placeholder: false })).toBe("Sample Express · being booked")
  })
})

describe("the delivery label's barcode", () => {
  const parcel = { courier: "carrybee", label: "CarryBee", state: "booked", placeholder: false, consignment_id: "CB1", tracking_code: "CB1", tracking_url: null, courier_status: "", booked_at: null, checked_at: null }
  it("carries the courier's tracking code once a real parcel is booked", () => {
    expect(labelCode({ number: 581, shipment: parcel })).toBe("CB1")
    expect(labelCode({ number: 581, shipment: null })).toBe("ORD581")
    // a test parcel's made-up code would mislead a rider
    expect(labelCode({ number: 581, shipment: { ...parcel, placeholder: true, tracking_code: "TEST-ORD581" } })).toBe("ORD581")
  })
})

describe("how late the call is", () => {
  it("amber from 6 hours, red from a day, only while waiting for the call", () => {
    expect(waitTone("pending", "2026-11-29T07:00:00Z", now)).toBe("plain")
    expect(waitTone("pending", "2026-11-29T06:00:00Z", now)).toBe("warn")
    expect(waitTone("pending", "2026-11-28T12:00:00Z", now)).toBe("bad")
    expect(waitTone("confirmed", "2026-11-20T12:00:00Z", now)).toBe("plain")
  })
})

describe("what the number did before", () => {
  it("in one plain sentence, red only when it matters", () => {
    expect(riskLine({ earlier: 0, delivered: 0, refused: 0, level: "new" })).toEqual({ text: "First order from this number", tone: "plain" })
    expect(riskLine({ earlier: 3, delivered: 3, refused: 0, level: "low" })).toEqual({ text: "3 earlier orders from this number, none cancelled or returned", tone: "plain" })
    expect(riskLine({ earlier: 3, delivered: 2, refused: 1, level: "medium" })).toEqual({ text: "This number cancelled or returned 1 of 3 earlier orders", tone: "warn" })
    expect(riskLine({ earlier: 2, delivered: 0, refused: 2, level: "high" }).tone).toBe("bad")
  })
})

describe("what the customer hears", () => {
  it("is added to the toast only when there is something to say", () => {
    expect(smsSaid("queued")).toBe("The customer will get an SMS.")
    expect(smsSaid("none")).toBe("")
    expect(smsSaid("off")).toBe("")
    expect(withSms("#12 confirmed", "queued")).toBe("#12 confirmed · The customer will get an SMS.")
    expect(withSms("#12 confirmed", "not_connected")).toBe("#12 confirmed · No SMS sent: SMS is not connected.")
    expect(withSms("#12 confirmed", "none")).toBe("#12 confirmed")
  })
})

describe("calls that did not settle an order", () => {
  const call = (outcome: string, created_at: string, note = "") => ({ outcome, note, by: "Owner", created_at })

  it("says nothing before the first one", () => {
    expect(callLine([], now)).toBeNull()
  })

  it("counts them and tells the last", () => {
    expect(callLine([call("no_answer", "2026-11-29T09:00:00Z")], now)).toBe("No answer · 3 hours ago")
    expect(callLine([call("no_answer", "2026-11-29T09:00:00Z"), call("call_later", "2026-11-29T11:00:00Z", "after 5pm")], now)).toBe("Call later · after 5pm · 1 hour ago · 2 calls")
  })
})

describe("what Steadfast knows of a number", () => {
  const found = { connected: true, delivered_percent: 92, cancelled_percent: 7, volume: "high", reports: 0 }

  it("says the share delivered and how many parcels that is of", () => {
    expect(historyLine(found)).toEqual({ text: "92% delivered, 7% cancelled · 21 to 200 parcels", tone: "plain" })
  })

  it("warns when many came back or someone reported the number", () => {
    expect(historyLine({ ...found, delivered_percent: 60, cancelled_percent: 40 }).tone).toBe("bad")
    expect(historyLine({ ...found, reports: 2 })).toEqual({ text: "92% delivered, 7% cancelled · 21 to 200 parcels · fraud reports: 2", tone: "bad" })
  })

  it("does not call a new number bad", () => {
    expect(historyLine({ ...found, delivered_percent: null, cancelled_percent: null, volume: "none" })).toEqual({ text: "No finished parcel with Steadfast yet", tone: "plain" })
  })
})

describe("the delivery charge taken in advance", () => {
  const order = { status: "pending", delivery_paisa: 6000, advance: null }
  const paid = { amount_paisa: 6000, method: "bkash", trx_id: "AB12CD34EF", by: "Owner", received_at: "2026-12-03T08:00:00Z" }

  it("is offered only before the parcel goes, and only where delivery costs something", () => {
    expect(advanceChoices(order)).toEqual({ take: true, remove: false })
    expect(advanceChoices({ ...order, status: "confirmed" }).take).toBe(true)
    expect(advanceChoices({ ...order, status: "booked" }).take).toBe(false)
    expect(advanceChoices({ ...order, delivery_paisa: 0 }).take).toBe(false)
  })

  it("can be removed unless the parcel is out or delivered", () => {
    for (const status of ["pending", "confirmed", "returned", "cancelled"]) expect(advanceChoices({ ...order, status, advance: paid })).toEqual({ take: false, remove: true })
    for (const status of ["booked", "in_transit", "delivered"]) expect(advanceChoices({ ...order, status, advance: paid })).toEqual({ take: false, remove: false })
  })
})
