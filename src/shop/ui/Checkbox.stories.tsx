import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Checkbox } from "./Checkbox"

const meta = preview.meta({
  title: "UI/Checkbox",
  component: Checkbox,
  args: { name: "sms", label: "Send me order updates by SMS", hint: "Sample: one message when your order leaves the shop." },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
})

/** A tap anywhere on the row counts. */
export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    const box = canvas.getByRole("checkbox", { name: "Send me order updates by SMS" })
    await expect(box).not.toBeChecked()
    await userEvent.click(box)
    await expect(box).toBeChecked()
    await userEvent.click(box)
    await expect(box).not.toBeChecked()
  },
})
export const Checked = meta.story({ args: { name: "door", label: "Leave it at the door", hint: undefined, defaultChecked: true } })
export const WithError = meta.story({
  args: { name: "terms", label: "I agree to the delivery terms", hint: undefined, required: true, error: "Tick this box to go on" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("checkbox")).toBeInvalid()
    await expect(canvas.getByText("Tick this box to go on")).toBeVisible()
  },
})
export const Disabled = meta.story({
  args: { name: "gift", label: "Gift wrap (disabled)", hint: undefined, disabled: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("checkbox")).toBeDisabled()
  },
})
export const DisabledChecked = meta.story({ args: { name: "bags", label: "Paper bags (disabled, ticked)", hint: undefined, disabled: true, defaultChecked: true } })
