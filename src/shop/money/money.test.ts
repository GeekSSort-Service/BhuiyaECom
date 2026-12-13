import { describe, expect, it } from "vitest"
import { formatMoney, toMinor } from "./money"

// The store API sends amounts as decimals in whole units (12.5). The shop works in integer minor units (1250), like the
// rest of the system (RULES 3.1), and only turns them back into text to show.
describe("toMinor", () => {
  it("turns whole units into integer minor units", () => {
    expect(toMinor(12.5)).toBe(1250)
    expect(toMinor(0)).toBe(0)
    expect(toMinor(185)).toBe(18500)
  })

  it("does not let a floating point error leak in", () => {
    expect(toMinor(0.1 + 0.2)).toBe(30)
    expect(toMinor(1.005)).toBe(101)
    expect(Number.isInteger(toMinor(19.99))).toBe(true)
    expect(toMinor(19.99)).toBe(1999)
  })

  it("refuses something that is not a number", () => {
    expect(() => toMinor(Number.NaN)).toThrow()
    expect(() => toMinor(Number.POSITIVE_INFINITY)).toThrow()
  })
})

describe("formatMoney", () => {
  it("formats in the currency it is given (nothing is built in), upper or lower case", () => {
    expect(formatMoney(1250, "usd")).toBe("$12.50")
    expect(formatMoney(1250, "EUR")).toBe("€12.50")
  })

  it("shows kina the way Papua New Guinea writes it: K before the amount, no space (docs/png-conversion-plan.md)", () => {
    expect(formatMoney(1250, "pgk")).toBe("K12.50")
    expect(formatMoney(125050, "PGK")).toBe("K1,250.50")
    expect(formatMoney(0, "pgk")).toBe("K0.00")
    expect(formatMoney(-500, "pgk")).toBe("-K5.00")
  })

  it("shows a currency the locale has no symbol for by its code", () => {
    expect(formatMoney(1250, "chf")).toContain("12.50")
    expect(formatMoney(1250, "chf")).toContain("CHF")
  })

  it("still shows the amount if the currency code is not one the browser knows", () => {
    expect(formatMoney(1250, "x1")).toBe("12.50 X1")
  })

  it("formats negative amounts and zero", () => {
    expect(formatMoney(0, "usd")).toBe("$0.00")
    expect(formatMoney(-500, "usd")).toBe("-$5.00")
  })
})
