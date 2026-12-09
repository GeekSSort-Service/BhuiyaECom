import { describe, expect, it } from "vitest"
import { formatWhen } from "./time"

describe("formatWhen", () => {
  it("prints the same words in every runtime: month, day, comma, 12-hour time with a plain space (Node and Chrome disagree on 'at' and on the narrow space)", () => {
    expect(formatWhen("2026-12-09T03:30:00Z", "Pacific/Port_Moresby")).toBe("Dec 9, 1:30 PM")
  })

  it("uses the shop's time zone, not the machine's", () => {
    expect(formatWhen("2026-12-09T03:30:00Z", "UTC")).toBe("Dec 9, 3:30 AM")
    expect(formatWhen("2026-12-09T23:30:00Z", "Pacific/Port_Moresby")).toBe("Dec 10, 9:30 AM")
  })

  it("handles midnight and noon, and pads the minutes", () => {
    expect(formatWhen("2026-12-09T00:05:00Z", "UTC")).toBe("Dec 9, 12:05 AM")
    expect(formatWhen("2026-12-09T12:00:00Z", "UTC")).toBe("Dec 9, 12:00 PM")
  })
})
