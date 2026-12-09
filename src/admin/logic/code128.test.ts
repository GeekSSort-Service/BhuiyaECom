import { describe, expect, it } from "vitest"
import { code128, PATTERNS } from "./code128"

describe("Code 128 barcodes", () => {
  it("has 107 different symbols, each 11 modules wide (the stop 13)", () => {
    expect(PATTERNS).toHaveLength(107)
    expect(new Set(PATTERNS).size).toBe(107)
    PATTERNS.forEach((pattern, value) => {
      const width = [...pattern].reduce((sum, d) => sum + Number(d), 0)
      expect(width, String(value)).toBe(value === 106 ? 13 : 11)
    })
  })

  it("starts with Start B, ends with the check symbol and stop", () => {
    // P J J 1 2 3 C: (104 + 48×1 + 42×2 + 42×3 + 17×4 + 18×5 + 19×6 + 35×7) mod 103 = 879 mod 103 = 55
    const { values } = code128("PJJ123C")
    expect(values).toEqual([104, 48, 42, 42, 17, 18, 19, 35, 55, 106])
  })

  it("gives bars and spaces adding up to the full width, with quiet zones", () => {
    const { bars, modules } = code128("ORD93")
    // (5 characters + start + check) × 11 + stop 13
    expect(modules).toBe(7 * 11 + 13)
    expect(bars.reduce((sum, bar) => Math.max(sum, bar.x + bar.width), 0)).toBe(modules)
    expect(bars[0]).toEqual({ x: 0, width: 2 })
  })

  it("refuses what it cannot encode", () => {
    expect(() => code128("৳")).toThrow()
    expect(() => code128("")).toThrow()
  })
})
