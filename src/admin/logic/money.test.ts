import { describe, expect, it } from "vitest"
import { paisaToTaka, takaShown, takaToPaisa } from "./money"

describe("what is typed in taka becomes whole paisa", () => {
  it("never by multiplying a fraction", () => {
    // 19.99 * 100 is 1998.9999999999998 and 0.07 * 100 is 7.000000000000001 in JavaScript
    expect(takaToPaisa("19.99")).toBe(1999)
    expect(takaToPaisa("0.07")).toBe(7)
    expect(takaToPaisa("1.1")).toBe(110)
    expect(takaToPaisa("450")).toBe(45000)
    expect(takaToPaisa("0")).toBe(0)
  })

  it("understands spaces, commas and Bangla digits", () => {
    expect(takaToPaisa(" 1,250.50 ")).toBe(125050)
    expect(takaToPaisa("৪৫০")).toBe(45000)
    expect(takaToPaisa("১৯.৯৯")).toBe(1999)
  })

  it("refuses what it cannot be sure of", () => {
    for (const typed of ["", " ", "12.345", "-5", "+5", "1.2.3", "12a", ".", "1e3", "NaN", "999999999999"]) {
      expect(takaToPaisa(typed), typed).toBeNull()
    }
  })
})

describe("paisa shown as taka", () => {
  it("shows decimals only when there are some", () => {
    expect(paisaToTaka(45000)).toBe("450")
    expect(paisaToTaka(54405)).toBe("544.05")
    expect(paisaToTaka(29550)).toBe("295.50")
    expect(paisaToTaka(5)).toBe("0.05")
    expect(paisaToTaka(0)).toBe("0")
  })
})

describe("a figure on the dashboard", () => {
  it("has the taka sign and thousands marked", () => {
    expect(takaShown(0)).toBe("৳0")
    expect(takaShown(45800)).toBe("৳458")
    // lakh and crore, as the old admin printed it
    expect(takaShown(123456789)).toBe("৳12,34,567.89")
    expect(takaShown(10264000)).toBe("৳1,02,640")
    expect(takaShown(1000000000)).toBe("৳1,00,00,000")
    expect(takaShown(100000)).toBe("৳1,000")
    expect(takaShown(-250050)).toBe("-৳2,500.50")
  })
})
