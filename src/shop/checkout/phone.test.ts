import { describe, expect, it } from "vitest"
import { makePhoneRules, phoneError, pngPhoneRules, toE164 } from "./phone"

describe("phoneError with pngPhoneRules (Papua New Guinea mobiles: +675, 8 digits starting 7; unverified, docs/png-conversion-plan.md risk 2)", () => {
  const ok = (text: string) => expect(phoneError(text, pngPhoneRules), text).toBeNull()
  const bad = (text: string) => expect(phoneError(text, pngPhoneRules), text).toEqual(expect.any(String))

  it("accepts a national number with or without a space", () => {
    ok("7000 0000")
    ok("70000000")
  })

  it("accepts the number with the country code, written with a plus, spaces or dashes", () => {
    ok("+675 7000 0000")
    ok("675-7000-0000")
    ok("+675 (7000) 0000")
    ok("00675 7000 0000")
  })

  it("refuses too few or too many digits", () => {
    bad("7000 000")
    bad("7000 00000")
  })

  it("refuses letters and a number that does not start with 7", () => {
    bad("7000 abcd")
    bad("phone")
    bad("3000 0000")
  })

  it("says what is missing when nothing was typed", () => {
    expect(phoneError("   ", pngPhoneRules)).toBe("Enter your mobile number")
    expect(phoneError("123", pngPhoneRules)).toContain("7000 0000")
  })
})

describe("toE164", () => {
  it("turns an accepted number into the one stored form, and a refused one into null", () => {
    expect(toE164("7000 0000", pngPhoneRules)).toBe("+67570000000")
    expect(toE164("675-7123-4567", pngPhoneRules)).toBe("+67571234567")
    expect(toE164("7000", pngPhoneRules)).toBeNull()
  })
})

describe("makePhoneRules", () => {
  it("is plain data (it crosses from a server page into a client form), with the prefix and sample to show", () => {
    expect(JSON.parse(JSON.stringify(pngPhoneRules))).toEqual(pngPhoneRules)
    expect(pngPhoneRules.prefix).toBe("+675")
    expect(pngPhoneRules.example).toBe("7000 0000")
  })

  it("makes rules for another country without touching any component", () => {
    const rules = makePhoneRules({ countryCode: "61", national: /^4\d{8}$/, example: "400 000 000" })
    expect(rules.prefix).toBe("+61")
    expect(phoneError("+61 400 000 000", rules)).toBeNull()
    expect(phoneError("7000 0000", rules)).not.toBeNull()
    expect(toE164("0400 000 000", rules)).toBeNull()
  })
})
