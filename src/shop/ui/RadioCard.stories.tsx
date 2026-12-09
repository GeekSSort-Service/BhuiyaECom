import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { RadioCard } from "./RadioGroup"

// One card alone is only meant for a caller's own fieldset: the decorator is that fieldset.
const meta = preview.meta({
  title: "UI/RadioCard",
  component: RadioCard,
  args: { name: "delivery", value: "standard", label: "Standard delivery", hint: "Sample: tomorrow, any time of day" },
  decorators: [
    (Story) => (
      <fieldset className="max-w-sm">
        <legend className="mb-1.5 font-semibold">How do you want your order?</legend>
        <Story />
      </fieldset>
    ),
  ],
})

export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    const radio = canvas.getByRole("radio", { name: "Standard delivery" })
    await expect(radio).not.toBeChecked()
    await userEvent.click(radio)
    await expect(radio).toBeChecked()
  },
})
export const Picked = meta.story({ args: { defaultChecked: true } })
export const Disabled = meta.story({ args: { label: "Pick up at the shop", hint: "Not offered yet", value: "pickup", disabled: true } })
export const Invalid = meta.story({ args: { invalid: true, required: true } })
