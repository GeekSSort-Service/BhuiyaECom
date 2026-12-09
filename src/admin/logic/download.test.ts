import { describe, expect, it } from "vitest"
import { fileNameFrom } from "./download"

describe("the name a download is saved under", () => {
  it("is the one the server gave", () => {
    expect(fileNameFrom('attachment; filename="sample-shop-report-2026-10.xlsx"', "report.xlsx")).toBe("sample-shop-report-2026-10.xlsx")
    expect(fileNameFrom("attachment; filename=shop-orders.csv", "x.csv")).toBe("shop-orders.csv")
  })

  it("falls back when there is none, and never names a folder or a hidden file", () => {
    expect(fileNameFrom(null, "report.xlsx")).toBe("report.xlsx")
    expect(fileNameFrom("attachment", "report.csv")).toBe("report.csv")
    expect(fileNameFrom('attachment; filename="../../.bashrc"', "safe.csv")).toBe("bashrc")
    expect(fileNameFrom('attachment; filename="..."', "safe.csv")).toBe("safe.csv")
  })
})
