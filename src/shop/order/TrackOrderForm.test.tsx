// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { pngPhoneRules } from "@/shop/checkout/phone"
import { trackedOrder } from "@/shop/testing/checkout"
import { TrackOrderForm } from "./TrackOrderForm"
import type { TrackResult } from "./types"

const zone = "Pacific/Port_Moresby"
const setup = (answer: TrackResult) => {
  const onSubmit = vi.fn(async (): Promise<TrackResult> => answer)
  render(<TrackOrderForm rules={pngPhoneRules} timeZone={zone} onSubmit={onSubmit} />)
  return onSubmit
}
async function search(number: string, phone: string) {
  const order = screen.getByRole("textbox", { name: "Order number" })
  const mobile = screen.getByRole("textbox", { name: "Mobile number" })
  await userEvent.clear(order)
  await userEvent.clear(mobile)
  await userEvent.type(order, number)
  await userEvent.type(mobile, phone)
  await userEvent.click(screen.getByRole("button", { name: "Track order" }))
}

describe("TrackOrderForm", () => {
  it("asks for the order number (number keypad, no autofill) and the mobile number", () => {
    setup({ kind: "notFound" })
    const order = screen.getByRole("textbox", { name: "Order number" })
    expect(order).toHaveAttribute("inputmode", "numeric")
    expect(order).toHaveAttribute("autocomplete", "off")
    expect(screen.getByRole("textbox", { name: "Mobile number" })).toHaveAttribute("autocomplete", "tel-national")
  })

  it("does not search with a missing or wrong-looking number", async () => {
    const onSubmit = setup({ kind: "notFound" })
    await userEvent.click(screen.getByRole("button", { name: "Track order" }))
    expect(onSubmit).not.toHaveBeenCalled()
    expect(screen.getByRole("textbox", { name: "Order number" })).toHaveAttribute("aria-invalid", "true")
    expect(screen.getByRole("textbox", { name: "Order number" })).toHaveFocus()
  })

  it("sends what was typed and shows the order's progress when found", async () => {
    const onSubmit = setup({ kind: "found", order: trackedOrder() })
    await search("#1042", "7000 0000")
    expect(onSubmit).toHaveBeenCalledWith({ orderNumber: "#1042", phone: "7000 0000" })
    expect(await screen.findByRole("heading", { name: "Order #1042 for Mere, Port Moresby" })).toHaveFocus()
    expect(screen.getByRole("list", { name: "Order progress" })).toBeInTheDocument()
  })

  it("says exactly the same for a wrong number and a wrong phone, and marks neither field", async () => {
    setup({ kind: "notFound" })
    await search("1042", "7999 9999")
    const first = (await screen.findByRole("alert")).textContent
    await search("9999", "7000 0000")
    expect((await screen.findByRole("alert")).textContent).toBe(first)
    expect(first).toContain("We could not find that order")
    expect(screen.getByRole("textbox", { name: "Order number" })).not.toHaveAttribute("aria-invalid")
    expect(screen.getByRole("textbox", { name: "Mobile number" })).not.toHaveAttribute("aria-invalid")
  })

  it("asks the shopper to wait after too many tries", async () => {
    setup({ kind: "rateLimited" })
    await search("1042", "7000 0000")
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many tries. Please wait a few minutes and try again.")
  })
})
