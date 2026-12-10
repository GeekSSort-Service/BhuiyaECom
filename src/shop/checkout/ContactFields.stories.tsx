import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ContactFields } from "./ContactFields"
import { pngPhoneRules } from "./phone"

const meta = preview.meta({
  title: "Checkout/ContactFields",
  component: ContactFields,
  args: { idPrefix: "contact", rules: pngPhoneRules },
  decorators: [(Story) => <div className="w-full max-w-2xl rounded-xl border border-line bg-card p-5 shadow-card"><Story /></div>],
})

/** One Full name field and the mobile number. */
export const Empty = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: /Full name/ })).toBeInTheDocument()
    await expect(canvas.getByRole("textbox", { name: /Mobile number/ })).toBeInTheDocument()
  },
})

export const Filled = meta.story({ args: { defaults: { fullName: "Mere Kila", phone: "7000 0000" } } })

export const WithErrors = meta.story({
  args: { errors: { fullName: "Enter your full name", phone: "Enter your mobile number" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: /Full name/ })).toHaveAttribute("aria-invalid", "true")
    await expect(canvas.getByRole("textbox", { name: /Mobile number/ })).toHaveAttribute("aria-invalid", "true")
  },
})

export const Phone = meta.story({ args: { errors: { fullName: "Enter your full name" } }, globals: { viewport: { value: "mobile2", isRotated: false } } })
