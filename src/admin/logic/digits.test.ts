import { describe, expect, it } from "vitest"
import { numberBox, westernDigits } from "./digits"

describe("Bangla digits typed into a number box", () => {
  it("become the digits the boxes read", () => {
    expect(westernDigits("১২")).toBe("12")
    expect(westernDigits("৳১,০২৬.৫০")).toBe("৳1,026.50")
    expect(westernDigits("০১৭১১-০০০০০০")).toBe("01711-000000")
    expect(westernDigits("Sample 12")).toBe("Sample 12")
  })

  it("only in boxes for numbers, money and phones", () => {
    // a stand-in for a page's box: its tag, its type and its inputmode
    const box = (attributes: Record<string, string>, tagName = "INPUT") =>
      ({ tagName, type: attributes.type ?? "text", getAttribute: (name: string) => attributes[name] ?? null }) as unknown as HTMLInputElement
    expect(numberBox(box({ inputmode: "numeric" }))).toBe(true)
    expect(numberBox(box({ inputmode: "decimal" }))).toBe(true)
    expect(numberBox(box({ type: "tel" }))).toBe(true)
    expect(numberBox(box({ type: "number" }))).toBe(true)
    expect(numberBox(box({ type: "text" }))).toBe(false)
    expect(numberBox(box({ inputmode: "numeric" }, "TEXTAREA"))).toBe(false)
  })
})
