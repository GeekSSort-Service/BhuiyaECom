import { describe, expect, it } from "vitest"
import { dhakaDay, dhakaMinute, dhakaShown, fromDhakaMinute } from "./day"

describe("the Dhaka day", () => {
  it("starts six hours before the UTC one", () => {
    expect(dhakaDay(new Date("2026-11-29T17:59:59Z"))).toBe("2026-11-29")
    expect(dhakaDay(new Date("2026-11-29T18:00:00Z"))).toBe("2026-11-30")
    expect(dhakaDay(new Date("2026-12-31T20:00:00Z"))).toBe("2027-01-01")
  })
})

describe("a moment typed in a date-and-time box", () => {
  it("is Dhaka time, whatever the computer's own zone", () => {
    expect(dhakaMinute("2026-11-30T18:30:00Z")).toBe("2026-12-01T00:30")
    expect(fromDhakaMinute("2026-12-01T00:30")).toBe("2026-11-30T18:30:00.000Z")
    expect(fromDhakaMinute("")).toBeNull()
    expect(fromDhakaMinute(dhakaMinute("2027-01-05T04:15:00Z"))).toBe("2027-01-05T04:15:00.000Z")
    expect(dhakaShown("2026-11-30T18:30:00Z")).toBe("1 Dec 2026, 00:30")
  })
})
