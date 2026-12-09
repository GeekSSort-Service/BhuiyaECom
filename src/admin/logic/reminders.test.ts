import { describe, expect, it } from "vitest"
import { csvCell, csvFile, dhakaDay, insertAt, phoneForSheet, runsOut, whatsapp } from "./reminders"

describe("reminders", () => {
  it("says when a product runs out", () => {
    expect(runsOut(12)).toEqual({ text: "12 days left", tone: "plain" })
    expect(runsOut(5)).toEqual({ text: "5 days left", tone: "warn" })
    expect(runsOut(1)).toEqual({ text: "1 day left", tone: "warn" })
    expect(runsOut(0)).toEqual({ text: "Runs out today", tone: "bad" })
    expect(runsOut(-3)).toEqual({ text: "Ran out 3 days ago", tone: "bad" })
  })

  it("counts days in Dhaka, not on the computer's clock", () => {
    // 20:00 UTC on 30 Nov is already 1 Dec in Dhaka
    const late = new Date("2026-11-30T20:00:00Z")
    expect(dhakaDay(0, late)).toBe("2026-12-01")
    expect(dhakaDay(3, late)).toBe("2026-12-04")
    expect(dhakaDay(31, late)).toBe("2027-01-01")
  })

  it("opens WhatsApp with the message", () => {
    expect(whatsapp("01712345678", "Hi & bye")).toBe("https://wa.me/8801712345678?text=Hi%20%26%20bye")
  })

  it("puts a placeholder where the cursor is", () => {
    expect(insertAt("Hello !", 6, 6, "customer_name")).toEqual({ text: "Hello {customer_name}!", cursor: 21 })
    expect(insertAt("Hello you!", 6, 9, "shop_name")).toEqual({ text: "Hello {shop_name}!", cursor: 17 })
  })

  it("writes a CSV a spreadsheet opens safely", () => {
    expect(csvCell("Rahima")).toBe("Rahima")
    expect(csvCell("Dhaka, Mirpur")).toBe('"Dhaka, Mirpur"')
    expect(csvCell('She said "hi"')).toBe('"She said ""hi"""')
    expect(csvCell("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)")
    expect(csvCell("+8801712")).toBe("'+8801712")
    expect(csvCell("@sum")).toBe("'@sum")
    expect(csvCell(1250)).toBe("1250")
    expect(csvFile([["Name", "Phone"], ["রহিমা", "01712-345678"]])).toBe("\uFEFFName,Phone\r\nরহিমা,01712-345678\r\n")
  })

  it("keeps the first 0 of a phone in a spreadsheet", () => {
    expect(phoneForSheet("01712345678")).toBe("01712-345678")
    expect(phoneForSheet("123")).toBe("123")
  })
})
