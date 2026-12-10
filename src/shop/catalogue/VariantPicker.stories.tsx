import { useState } from "react"
import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import type { DetailVariant } from "./detail"
import { VariantPicker } from "./VariantPicker"

const variants: DetailVariant[] = [
  { id: "variant_31", title: "1 kg", priceMinor: 650, wasMinor: 790, soldOut: false, maxQuantity: 40 },
  { id: "variant_32", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 3 },
  { id: "variant_33", title: "10 kg", priceMinor: 5400, wasMinor: null, soldOut: true, maxQuantity: 0 },
]

const meta = preview.meta({
  title: "Catalogue/VariantPicker",
  component: VariantPicker,
  args: { variants, value: "variant_31", currencyCode: "pgk", onChange: () => {} },
  // The choice is held here, so a click shows the picked state.
  render: (args) => {
    const [value, setValue] = useState(args.value)
    return <VariantPicker {...args} value={value} onChange={setValue} />
  },
})

/** Picked (tick, tint, doubled edge), another option, sold out (dashed, in words). */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("group", { name: "Choose an option" })).toBeInTheDocument()
    await expect(canvas.getByRole("radio", { name: /1 kg/ })).toBeChecked()
    await expect(canvas.getByRole("radio", { name: /10 kg.*sold out/i })).toBeDisabled()
  },
})
export const ChooseAnother = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("radio", { name: /5 kg/ }))
    await expect(canvas.getByRole("radio", { name: /5 kg/ })).toBeChecked()
    await expect(canvas.getByRole("radio", { name: /1 kg/ })).not.toBeChecked()
  },
})
export const KeyboardArrows = meta.story({
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("radio", { name: /1 kg/ }).focus()
    await userEvent.keyboard("{ArrowRight}")
    await expect(canvas.getByRole("radio", { name: /5 kg/ })).toBeChecked()
  },
})
export const SecondPicked = meta.story({ args: { value: "variant_32" } })
/** One option is nothing to choose: nothing is drawn. */
export const SingleOption = meta.story({
  args: { variants: variants.slice(0, 1) },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("radio")).not.toBeInTheDocument()
  },
})
