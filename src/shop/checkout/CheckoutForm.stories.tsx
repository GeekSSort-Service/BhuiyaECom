import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { addressChoices, checkoutSummary, deliveryOptions } from "@/shop/testing/checkout"
import { CheckoutForm } from "./CheckoutForm"
import { pngPhoneRules } from "./phone"
import type { CheckoutValues, PlaceResult } from "./types"
import { validateCheckout } from "./validate"
import { formValues } from "./values"

const filled: Partial<CheckoutValues> = {
  fullName: "Mere Kila", phone: "7000 0000", address1: "Lot 5, Section 12", area: "Boroko", city: "Port Moresby", province: "National Capital District", deliveryOptionId: "standard",
}
const context = { rules: pngPhoneRules, provinceRequired: true, cityIsChoice: false, deliveryRequired: true }
const accepted = async (): Promise<PlaceResult> => ({ ok: true, orderId: "order_sample" })

// onSubmit is a client-side callback: nothing here places an order or calls the API.
const meta = preview.meta({
  title: "Checkout/CheckoutForm",
  component: CheckoutForm,
  parameters: { layout: "fullscreen" },
  args: {
    summary: checkoutSummary("pgk", { deliveryMinor: null, totalMinor: 3400 }),
    options: deliveryOptions,
    choices: addressChoices(),
    rules: pngPhoneRules,
    onSubmit: fn(accepted),
  },
  decorators: [(Story) => <div className="mx-auto w-full max-w-6xl p-4"><Story /></div>],
})

const box = (canvas: { getByRole: (role: "textbox", opts: { name: RegExp }) => HTMLElement }, name: RegExp) => canvas.getByRole("textbox", { name })

/** Two columns from 64rem (summary sticky right), one on a phone (summary closed first). */
export const Idle = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /Place order/ })).toBeEnabled()
  },
})

/** Nothing is wrong before the shopper has typed, even after passing through a field. */
export const PassingThroughAField = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(box(canvas, /Full name/))
    await userEvent.tab()
    await expect(box(canvas, /Full name/)).not.toHaveAttribute("aria-invalid")
  },
})

/** A field is checked when the shopper leaves it after typing, and the error clears as soon as it is fixed. */
export const CheckedOnBlur = meta.story({
  play: async ({ canvas, userEvent }) => {
    const phone = box(canvas, /Mobile number/)
    await userEvent.type(phone, "7000")
    await userEvent.tab()
    await expect(phone).toHaveAttribute("aria-invalid", "true")
    await expect(phone).toHaveAccessibleDescription(expect.stringContaining("Enter a mobile number like 7000 0000"))
    await userEvent.type(phone, " 0000")
    await expect(phone).not.toHaveAttribute("aria-invalid")
  },
})

/** A failed submit does not send; the summary at the top takes the focus and links to each field. */
export const SubmitWithErrors = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Place order/ }))
    await expect(args.onSubmit).not.toHaveBeenCalled()
    const summary = await canvas.findByRole("alert")
    await expect(summary).toHaveTextContent("Check 6 details before you place your order")
    await userEvent.click(canvas.getByRole("link", { name: "Enter your mobile number" }))
    await expect(box(canvas, /Mobile number/)).toHaveFocus()
  },
})

/** The summary as it is after a server round trip without JavaScript: errors shown from the start. */
export const WithErrors = meta.story({
  args: {
    defaults: { phone: "7000" },
    initialErrors: validateCheckout({ ...formValues(new FormData()), phone: "7000" }, context),
  },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("alert")).toHaveTextContent(/Check \d+ details/)
  },
})

/** Fill every field, pick a delivery option and place the order: the values go out as typed, once. */
export const PlaceTheOrder = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(box(canvas, /Full name/), "Mere Kila")
    await userEvent.type(box(canvas, /Mobile number/), "7000 0000")
    await userEvent.type(box(canvas, /House, lot or street, or village/), "Lot 5, Section 12")
    await userEvent.type(box(canvas, /Town or district/), "Port Moresby")
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: /Province/ }), "Central")
    await userEvent.click(canvas.getByText("Standard delivery"))
    await userEvent.click(canvas.getByRole("button", { name: /Place order/ }))
    await expect(args.onSubmit).toHaveBeenCalledTimes(1)
    await expect(args.onSubmit).toHaveBeenCalledWith(expect.objectContaining({ fullName: "Mere Kila", phone: "7000 0000", province: "Central", deliveryOptionId: "standard", paymentMethodId: "cod", countryCode: "pg" }))
  },
})

/** The picked delivery price is added to the total the shopper is about to agree to. */
export const PickingDeliveryChangesTheTotal = meta.story({
  play: async ({ canvas, userEvent }) => {
    const place = canvas.getByRole("button", { name: /Place order/ })
    await expect(place).toHaveTextContent("PGK 34.00")
    await userEvent.click(canvas.getByText("Same-day delivery"))
    await expect(place).toHaveTextContent("PGK 49.00")
  },
})

/** The fields are inert and faded, the button busy: it cannot be sent twice. */
export const Placing = meta.story({
  args: { defaults: filled, pending: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /Place order/ })).toHaveAttribute("aria-busy", "true")
  },
})

/** The server's message at the top; every typed word is kept, and the shopper can try again. */
export const RefusedByTheShop = meta.story({
  args: { defaults: filled, initialMessage: "Sorry, an item in your bag is out of stock." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("We could not place your order")
    await expect(canvas.getByText("Sorry, an item in your bag is out of stock.")).toBeVisible()
    await expect(box(canvas, /Full name/)).toHaveValue("Mere Kila")
  },
})

/** The server answers a refusal on place: the message appears and the form stays filled. */
export const RefusedOnSubmit = meta.story({
  args: { defaults: filled, onSubmit: fn(async (): Promise<PlaceResult> => ({ ok: false, message: "Sorry, an item in your bag is out of stock." })) },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Place order/ }))
    await expect(await canvas.findByText("Sorry, an item in your bag is out of stock.")).toBeVisible()
    await expect(args.onSubmit).toHaveBeenCalledTimes(1)
    await expect(box(canvas, /Full name/)).toHaveValue("Mere Kila")
  },
})

/** The server's field errors go next to their fields and into the summary. */
export const RefusedWithFieldError = meta.story({
  args: { defaults: filled, onSubmit: fn(async (): Promise<PlaceResult> => ({ ok: false, fieldErrors: { phone: "This number cannot take orders" } })) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /Place order/ }))
    await expect(await canvas.findByRole("link", { name: "This number cannot take orders" })).toBeVisible()
    await expect(box(canvas, /Mobile number/)).toHaveAttribute("aria-invalid", "true")
  },
})

/** One delivery option is sent without asking. */
export const OnlyOneDeliveryOption = meta.story({ args: { options: [deliveryOptions[0]!] } })

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })

export const PhoneWithErrors = meta.story({
  args: { defaults: { phone: "7000" }, initialErrors: validateCheckout({ ...formValues(new FormData()), phone: "7000" }, context) },
  globals: { viewport: { value: "mobile2", isRotated: false } },
})
