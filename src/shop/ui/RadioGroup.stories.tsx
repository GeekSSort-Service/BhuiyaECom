import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { RadioGroup } from "./RadioGroup"

const delivery = [
  { value: "standard", label: "Standard delivery", hint: "Sample: tomorrow, any time of day" },
  { value: "slot", label: "Choose a time", hint: "Sample: pick a two-hour window" },
  { value: "pickup", label: "Pick up at the shop", hint: "Not offered yet", disabled: true },
]

const meta = preview.meta({
  title: "UI/RadioGroup",
  component: RadioGroup,
  args: { legend: "How do you want your order?", name: "delivery", options: delivery, defaultValue: "standard" },
  decorators: [
    (Story) => (
      <div className="max-w-3xl">
        <Story />
      </div>
    ),
  ],
})

/** Cards that are real radios: a tap anywhere on a card counts; arrow keys move between them. */
export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    const standard = canvas.getByRole("radio", { name: "Standard delivery" })
    const slot = canvas.getByRole("radio", { name: "Choose a time" })
    await expect(standard).toBeChecked()
    await expect(canvas.getByRole("radio", { name: "Pick up at the shop" })).toBeDisabled()
    await userEvent.click(slot)
    await expect(slot).toBeChecked()
    await expect(standard).not.toBeChecked()
    await userEvent.keyboard("{ArrowUp}")
    await expect(standard).toBeChecked()
  },
})
export const NothingPicked = meta.story({ args: { defaultValue: undefined } })
export const WithError = meta.story({
  args: { name: "delivery-error", hint: "Sample: the error state.", error: "Choose how you want your order", required: true, options: delivery.slice(0, 2), defaultValue: undefined },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radio", { name: "Standard delivery" })).toBeInvalid()
    await expect(canvas.getByRole("group")).toHaveAccessibleDescription(/Choose how you want your order/)
  },
})
