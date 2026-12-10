import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Select } from "./Select"

// Bare control, so each story names it with aria-label (in a form a Field gives it a visible label: see UI/Field).
const meta = preview.meta({
  title: "UI/Select",
  component: Select,
  args: {
    "aria-label": "Delivery area",
    defaultValue: "",
    children: (
      <>
        <option value="">Choose an area</option>
        <option value="a">Sample area A</option>
        <option value="b">Sample area B</option>
      </>
    ),
  },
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
    const select = canvas.getByRole("combobox", { name: "Delivery area" })
    await userEvent.selectOptions(select, "a")
    await expect(select).toHaveValue("a")
  },
})
export const Chosen = meta.story({ args: { defaultValue: "b" } })
export const Invalid = meta.story({
  args: { invalid: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox")).toBeInvalid()
  },
})
export const Disabled = meta.story({
  args: { disabled: true, defaultValue: "a" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox")).toBeDisabled()
  },
})
