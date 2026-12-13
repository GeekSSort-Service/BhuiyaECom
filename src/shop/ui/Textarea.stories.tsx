import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Textarea } from "./Textarea"

// Bare control, so each story names it with aria-label (in a form a Field gives it a visible label: see UI/Field).
const meta = preview.meta({
  title: "UI/Textarea",
  component: Textarea,
  args: { "aria-label": "Note for the rider", placeholder: "Sample: the blue gate" },
  decorators: [
    (Story) => (
      <div className="max-w-md">
        <Story />
      </div>
    ),
  ],
})

/** Grows as you type. */
export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    const note = canvas.getByRole("textbox", { name: "Note for the rider" })
    await userEvent.type(note, "Leave it at the blue gate")
    await expect(note).toHaveValue("Leave it at the blue gate")
  },
})
export const Filled = meta.story({ args: { defaultValue: "A long sample note. ".repeat(6) } })
export const Invalid = meta.story({
  args: { invalid: true, defaultValue: "A long sample note. ".repeat(6) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox")).toBeInvalid()
  },
})
export const Disabled = meta.story({
  args: { disabled: true, defaultValue: "Sample note" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("textbox")).toBeDisabled()
  },
})
