import { describe, expect, it } from "vitest"
import { t } from "./t"

describe("t", () => {
  it("gives the English text for a key", () => {
    expect(t("error.unavailable")).toMatch(/try again/i)
  })

  it("fills in {placeholders}", () => {
    expect(t("bag.added", { name: "Rice 1kg" })).toBe("Added Rice 1kg to your bag")
  })

  it("leaves a placeholder visible if no value was given, so a mistake shows up", () => {
    expect(t("bag.added")).toBe("Added {name} to your bag")
  })

  it("does not read a value as a pattern", () => {
    expect(t("bag.added", { name: "$& {name}" })).toBe("Added $& {name} to your bag")
  })
})
