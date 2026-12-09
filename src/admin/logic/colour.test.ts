import { describe, expect, it } from "vitest"
import { COLOURS, contrast, rgb, shades } from "./colour"

describe("the shop's colour", () => {
  it("reads six hex digits only", () => {
    expect(rgb("#0f766e")).toEqual([15, 118, 110])
    expect(rgb("#0F766E")).toEqual([15, 118, 110])
    expect(rgb("red")).toBeNull()
    expect(rgb("#12345")).toBeNull()
  })

  it("keeps a dark enough colour as it is", () => {
    expect(shades("#5442e0").acc).toBe("#5442e0")
  })

  it("darkens a light colour so links and white button text stay readable", () => {
    for (const light of ["#facc15", "#a3e635", "#ffffff", "#7dd3fc"]) {
      const s = shades(light)
      expect(contrast(s.acc, "#ffffff"), light).toBeGreaterThanOrEqual(4.5)
      expect(contrast("#ffffff", s.btn), light).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("lightens it for dark mode", () => {
    for (const [colour] of COLOURS) {
      const s = shades(colour)
      expect(contrast(s.accDark, "#111113"), colour).toBeGreaterThanOrEqual(4.5)
      expect(contrast("#ffffff", s.btnDark), colour).toBeGreaterThanOrEqual(4.5)
    }
  })

  it("falls back to violet for something that is not a colour", () => {
    expect(shades("nonsense").acc).toBe("#5442e0")
  })
})
