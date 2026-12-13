import { describe, expect, it } from "vitest"
import { helpGroups } from "./help"

describe("helpGroups", () => {
  it("has the four topics, in order, each with questions", () => {
    const groups = helpGroups()
    expect(groups.map((g) => g.title)).toEqual(["Ordering", "Delivery", "Payment", "Tracking"])
    for (const group of groups) expect(group.questions.length).toBeGreaterThan(0)
  })

  it("says the shop takes cash on delivery", () => {
    const payment = helpGroups().find((g) => g.title === "Payment")!
    expect(payment.questions.map((q) => q.answer).join(" ")).toMatch(/cash on delivery/i)
  })

  it("names the two delivery zones and links to the coverage page", () => {
    const delivery = helpGroups().find((g) => g.title === "Delivery")!
    const text = delivery.questions.map((q) => q.answer).join(" ")
    expect(text).toContain("National Capital District")
    expect(text).toMatch(/rest of Papua New Guinea/)
    expect(delivery.questions.map((q) => q.link?.href)).toContain("/coverage")
  })

  it("never states a delivery fee amount", () => {
    const text = helpGroups().flatMap((g) => g.questions.map((q) => q.answer)).join(" ")
    expect(text).not.toMatch(/K\s?\d|\d+\s?(kina|toea)/i)
  })

  it("sends a shopper to /track with the order number and mobile number", () => {
    const tracking = helpGroups().find((g) => g.title === "Tracking")!
    const track = tracking.questions.find((q) => q.link?.href === "/track")!
    expect(track.answer).toMatch(/order number/)
    expect(track.answer).toMatch(/mobile number/)
  })

  it("has no Returns topic until the owner writes the policy, then shows it word for word", () => {
    expect(helpGroups().some((g) => g.title === "Returns")).toBe(false)
    const returns = helpGroups({ returns: "Sample policy." }).find((g) => g.title === "Returns")!
    expect(returns.questions[0].answer).toBe("Sample policy.")
    expect(helpGroups({ returns: "   " }).some((g) => g.title === "Returns")).toBe(false)
  })
})
