// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"
import { makePhoneRules, pngPhoneRules } from "./phone"
import { PhoneField } from "./PhoneField"

describe("PhoneField", () => {
  it("is a named phone field that opens the phone keypad and offers the saved national number", () => {
    render(<PhoneField name="phone" rules={pngPhoneRules} />)
    const input = screen.getByRole("textbox", { name: "Mobile number" })
    expect(input).toHaveAttribute("type", "tel")
    expect(input).toHaveAttribute("inputmode", "tel")
    expect(input).toHaveAttribute("autocomplete", "tel-national")
    expect(input).toHaveAttribute("name", "phone")
    expect(input).toHaveAttribute("maxlength", "20")
  })

  it("shows the country code before the field and says it with the sample in the hint", () => {
    render(<PhoneField name="phone" rules={pngPhoneRules} />)
    expect(screen.getByText("+675")).toBeVisible()
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription(expect.stringContaining("+675, for example 7000 0000"))
  })

  it("keeps what the shopper typed, spaces and dashes included", async () => {
    render(<PhoneField name="phone" rules={pngPhoneRules} />)
    await userEvent.type(screen.getByRole("textbox"), "675-7000-0000")
    expect(screen.getByRole("textbox")).toHaveValue("675-7000-0000")
  })

  it("shows its error in words and marks the field invalid", () => {
    render(<PhoneField name="phone" rules={pngPhoneRules} error="Enter a mobile number like 7000 0000" required />)
    const input = screen.getByRole("textbox")
    expect(input).toHaveAttribute("aria-invalid", "true")
    expect(input).toBeRequired()
    expect(input).toHaveAccessibleDescription(expect.stringContaining("Error: Enter a mobile number like 7000 0000"))
  })

  it("takes another country's rules without any change to the component", () => {
    render(<PhoneField name="phone" rules={makePhoneRules({ countryCode: "61", national: /^4\d{8}$/, example: "400 000 000" })} />)
    expect(screen.getByText("+61")).toBeVisible()
    expect(screen.getByRole("textbox")).toHaveAccessibleDescription(expect.stringContaining("400 000 000"))
  })
})
