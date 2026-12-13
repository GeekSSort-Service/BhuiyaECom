import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { deliveryOptions } from "@/shop/testing/checkout"
import { DeliveryOptionPicker } from "./DeliveryOptionPicker"

const meta = preview.meta({
  title: "Checkout/DeliveryOptionPicker",
  component: DeliveryOptionPicker,
  args: { options: deliveryOptions, currencyCode: "pgk", onChange: fn() },
  decorators: [(Story) => <div className="w-full max-w-md"><Story /></div>],
})

/** Several options = radio cards with the price as a pill beside the name (Free in green words). */
export const Chosen = meta.story({
  args: { defaultValue: "standard" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radio", { name: /Standard delivery/ })).toBeChecked()
  },
})

/** Choosing tells the form which option, and the radio moves. */
export const Choosing = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByText("Same-day delivery"))
    await expect(canvas.getByRole("radio", { name: /Same-day delivery/ })).toBeChecked()
    await expect(args.onChange).toHaveBeenCalledWith("express")
  },
})

export const NothingChosen = meta.story({
  args: { error: "Choose a delivery option" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Choose a delivery option")).toBeVisible()
  },
})

/** One option is a statement, not a choice of one. */
export const OnlyOne = meta.story({
  args: { options: [deliveryOptions[1]!] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("radio")).not.toBeInTheDocument()
  },
})

export const OnlyOneFree = meta.story({
  args: { options: [{ id: "free", label: "Free delivery", priceMinor: 0, note: "Sample: we call before we come" }] },
})
