import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { TextInput } from "./TextInput"

// Bare control, so each story names it with aria-label (in a form a Field gives it a visible label: see UI/Field).
const meta = preview.meta({
  title: "UI/TextInput",
  component: TextInput,
  args: { "aria-label": "Full name" },
  decorators: [
    (Story) => (
      <div className="max-w-sm">
        <Story />
      </div>
    ),
  ],
})

export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    const input = canvas.getByRole("textbox", { name: "Full name" })
    await userEvent.type(input, "Mere Kila")
    await expect(input).toHaveValue("Mere Kila")
  },
})
export const Filled = meta.story({ args: { defaultValue: "Mere Kila" } })
export const Phone = meta.story({
  args: { "aria-label": "Phone number", type: "tel", inputMode: "tel", autoComplete: "tel", enterKeyHint: "next", placeholder: "Sample: 7000 0000" },
})
export const Invalid = meta.story({
  args: { "aria-label": "Phone number", type: "tel", inputMode: "tel", defaultValue: "7000", invalid: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox")).toBeInvalid()
  },
})
/** Shown on cream with a dashed edge: it can be copied, not changed. */
export const ReadOnly = meta.story({
  args: { "aria-label": "Order number", readOnly: true, defaultValue: "1042" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox")).toHaveAttribute("readonly")
  },
})
export const Disabled = meta.story({
  args: { "aria-label": "Email", type: "email", disabled: true, defaultValue: "sample@example.com" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox")).toBeDisabled()
  },
})
