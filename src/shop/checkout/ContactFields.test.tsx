// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ContactFields } from "./ContactFields"
import { pngPhoneRules } from "./phone"

describe("ContactFields", () => {
  it("asks for one full name (any alphabet, autofilled as the delivery name) and the mobile number", () => {
    render(<ContactFields idPrefix="c" rules={pngPhoneRules} />)
    const name = screen.getByRole("textbox", { name: "Full name" })
    expect(name).toHaveAttribute("autocomplete", "shipping name")
    expect(name).toBeRequired()
    expect(name).not.toHaveAttribute("pattern")
    expect(screen.getByRole("textbox", { name: "Mobile number" })).toHaveAttribute("autocomplete", "shipping tel-national")
  })

  it("asks before sending SMS: unticked unless the shopper said yes before", () => {
    const { unmount } = render(<ContactFields idPrefix="c" rules={pngPhoneRules} />)
    expect(screen.getByRole("checkbox", { name: "Send me SMS updates about this order" })).not.toBeChecked()
    unmount()
    render(<ContactFields idPrefix="c" rules={pngPhoneRules} defaults={{ smsOk: true }} />)
    expect(screen.getByRole("checkbox")).toBeChecked()
    expect(screen.getByRole("checkbox")).toHaveAttribute("name", "smsOk")
  })

  it("shows the errors it is given", () => {
    render(<ContactFields idPrefix="c" rules={pngPhoneRules} errors={{ fullName: "Enter your full name", phone: "Enter your mobile number" }} />)
    expect(screen.getByRole("textbox", { name: "Full name" })).toHaveAttribute("id", "c-fullName")
    expect(screen.getByRole("textbox", { name: "Full name" })).toHaveAccessibleDescription("Error: Enter your full name")
    expect(screen.getByRole("textbox", { name: "Mobile number" })).toHaveAttribute("id", "c-phone")
    expect(screen.getByRole("textbox", { name: "Mobile number" })).toHaveAttribute("aria-invalid", "true")
  })
})
