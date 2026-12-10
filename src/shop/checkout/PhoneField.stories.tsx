import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PhoneField } from "./PhoneField"
import { pngPhoneRules } from "./phone"

// The rules are a prop: the same component serves any country (RULES 3.9).
const meta = preview.meta({
  title: "Checkout/PhoneField",
  component: PhoneField,
  args: { name: "phone", rules: pngPhoneRules, required: true },
  decorators: [(Story) => <div className="w-full max-w-sm"><Story /></div>],
})

/** +675 as a chip before the field and in the hint; the phone keypad; autofill of the national number. */
export const Empty = meta.story({
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox", { name: /Mobile number/ })
    await expect(input).toHaveAttribute("inputmode", "tel")
    await expect(input).toHaveAttribute("autocomplete", "tel-national")
    await expect(canvas.getByText("+675")).toBeVisible()
  },
})

export const Filled = meta.story({
  args: { defaultValue: "+675 7000-0000" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: /Mobile number/ })).toHaveValue("+675 7000-0000")
  },
})

/** Keeps what the shopper types, spaces and dashes included. */
export const Typing = meta.story({
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole("textbox", { name: /Mobile number/ })
    await userEvent.type(input, "675-7000-0000")
    await expect(input).toHaveValue("675-7000-0000")
  },
})

export const Missing = meta.story({
  args: { error: "Enter your mobile number" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: /Mobile number/ })).toHaveAttribute("aria-invalid", "true")
  },
})

export const WrongNumber = meta.story({
  args: { defaultValue: "7000", error: "Enter a mobile number like 7000 0000" },
  play: async ({ canvas }) => {
    const input = canvas.getByRole("textbox", { name: /Mobile number/ })
    await expect(input).toHaveAttribute("aria-invalid", "true")
    await expect(input).toHaveAccessibleDescription(expect.stringContaining("Enter a mobile number like 7000 0000"))
  },
})
