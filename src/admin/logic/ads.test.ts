import { describe, expect, it } from "vitest"
import { addDays, foreignShown, lastDays, perClick, timesText, timesTone } from "./ads"

describe("the Ads page's rules", () => {
  it("counts calendar days, across months and years", () => {
    expect(addDays("2026-11-30", -29)).toBe("2026-11-01")
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28")
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01")
    expect(lastDays(30, "2026-11-30")).toEqual({ from: "2026-11-01", to: "2026-11-30" })
    expect(lastDays(1, "2026-11-30")).toEqual({ from: "2026-11-30", to: "2026-11-30" })
  })

  it("writes a ratio from tenths", () => {
    expect(timesText(27)).toBe("2.7×")
    expect(timesText(110)).toBe("11×")
    expect(timesText(0)).toBe("0×")
    expect(timesText(null)).toBe("—")
    expect([timesTone(30), timesTone(9), timesTone(15), timesTone(null)]).toEqual(["good", "bad", "plain", "plain"])
  })

  it("shows another currency without a float", () => {
    expect(foreignShown(1550, "USD")).toBe("USD 15.50")
    expect(foreignShown(123456789, "USD")).toBe("USD 1,234,567.89")
  })

  it("works out what a click cost, in whole paisa", () => {
    // ৳1,000 over 240 clicks: ৳4.1666… → ৳4.17
    expect(perClick(100_000, 240)).toBe(417)
    expect(perClick(100, 200)).toBe(1) // half a paisa rounds up
    expect(perClick(99, 200)).toBe(0)
    expect(perClick(5_000, 0)).toBeNull()
    expect(perClick(null, 30)).toBeNull()
    expect(perClick(undefined, 30)).toBeNull()
  })
})
