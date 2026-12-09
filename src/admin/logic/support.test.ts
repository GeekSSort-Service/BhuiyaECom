import { describe, expect, it } from "vitest"
import { dueText, orderLink, orderParts, smsParts } from "./support"

const now = new Date("2026-11-30T06:00:00Z")
const hoursFromNow = (hours: number) => new Date(now.getTime() + hours * 3_600_000).toISOString()

describe("when a message must be answered by", () => {
  it("counts the hours left, orange in the last twelve", () => {
    expect(dueText({ status: "open", due_at: hoursFromNow(30.5) }, now)).toEqual({ text: "Reply due in 30h", tone: "plain" })
    expect(dueText({ status: "open", due_at: hoursFromNow(11) }, now)).toEqual({ text: "Reply due in 11h", tone: "warn" })
    expect(dueText({ status: "open", due_at: hoursFromNow(0.5) }, now)).toEqual({ text: "Reply due within the hour", tone: "warn" })
  })

  it("says how late it is, in red", () => {
    expect(dueText({ status: "open", due_at: hoursFromNow(-5.2) }, now)).toEqual({ text: "5h overdue", tone: "bad" })
    expect(dueText({ status: "open", due_at: hoursFromNow(-0.1) }, now)).toEqual({ text: "1h overdue", tone: "bad" })
  })

  it("says when a resolved one was resolved, on the Dhaka day", () => {
    // 20:00 UTC on the 29th is the 30th in Dhaka
    expect(dueText({ status: "resolved", due_at: hoursFromNow(-100), resolved_at: "2026-11-29T20:00:00Z" }, now)).toEqual({ text: "Resolved 30 Nov", tone: "good" })
  })
})

describe("SMS length", () => {
  it("counts the messages a reply takes", () => {
    expect(smsParts("")).toBe(0)
    expect(smsParts("x".repeat(160))).toBe(1)
    expect(smsParts("x".repeat(161))).toBe(2)
    expect(smsParts("আ".repeat(70))).toBe(1)
    expect(smsParts("আ".repeat(71))).toBe(2)
  })
})

describe("order numbers in a message", () => {
  it("are cut out so each can be a link", () => {
    expect(orderParts("Where is #12? Also order 15 and Order no. 7")).toEqual([
      "Where is ",
      { said: "#12", number: "12" },
      "? Also ",
      { said: "order 15", number: "15" },
      " and ",
      { said: "Order no. 7", number: "7" },
    ])
    expect(orderParts("No number here")).toEqual(["No number here"])
    // a phone number is not an order
    expect(orderParts("Call 01712345678")).toEqual(["Call 01712345678"])
  })

  it("open the order desk on that order", () => {
    expect(orderLink("#12")).toBe("#/orders?open=12")
  })
})
