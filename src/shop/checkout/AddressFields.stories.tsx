import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { addressChoices } from "@/shop/testing/checkout"
import { AddressFields } from "./AddressFields"

const meta = preview.meta({
  title: "Checkout/AddressFields",
  component: AddressFields,
  args: { idPrefix: "address", choices: addressChoices() },
  decorators: [(Story) => <div className="w-full max-w-2xl rounded-xl border border-line bg-card p-5 shadow-card"><Story /></div>],
})

/** PNG address: house or village, suburb, town, province, landmark; no postcode; shipping autofill tokens. */
export const Empty = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: /House, lot or street, or village/ })).toBeInTheDocument()
    await expect(canvas.getByRole("combobox", { name: /Province/ })).toBeInTheDocument()
  },
})

export const WithErrors = meta.story({
  args: {
    defaults: { note: "A very long note. ".repeat(18) },
    errors: { address1: "Enter your house, street or village", city: "Enter your town or district", province: "Choose your province", note: "Keep this to 300 characters or fewer" },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox", { name: /House, lot or street, or village/ })).toHaveAttribute("aria-invalid", "true")
    await expect(canvas.getByRole("combobox", { name: /Province/ })).toHaveAttribute("aria-invalid", "true")
  },
})

/** The shop lists its towns: the town becomes a choice, not a text field. */
export const TownsFromTheShop = meta.story({
  args: {
    choices: addressChoices({ cities: [{ value: "Port Moresby", label: "Port Moresby" }, { value: "Lae", label: "Lae" }] }),
    defaults: { address1: "Lot 5, Section 12", area: "Boroko", city: "Port Moresby", province: "National Capital District" },
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: /Town or district/ })).toHaveValue("Port Moresby")
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })

/** In the checkout popup the rider's note starts folded away; it is still sent with the form. */
export const FoldedNote = meta.story({
  tags: ["ai-generated"],
  args: { foldNote: true },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("textbox", { name: /Landmark or note for the rider/ })).not.toBeVisible()
    await userEvent.click(canvas.getByText("Add a landmark or note for the rider (optional)"))
    await expect(canvas.getByRole("textbox", { name: /Landmark or note for the rider/ })).toBeVisible()
  },
})
