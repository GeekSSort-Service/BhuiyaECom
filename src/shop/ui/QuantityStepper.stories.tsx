import { useState } from "react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { QuantityStepper } from "./QuantityStepper"

// The stepper is controlled: the story keeps the number so it can be pressed, typed into and stepped with the arrow keys.
const meta = preview.meta({
  title: "UI/QuantityStepper",
  component: QuantityStepper,
  args: { value: 3, max: 5, label: "Milk sample", onChange: () => {} },
  render: function Render({ value: start, onChange, ...args }) {
    const [value, setValue] = useState(start)
    return (
      <QuantityStepper
        {...args}
        value={value}
        onChange={(next) => {
          setValue(next)
          onChange(next)
        }}
      />
    )
  },
})

const number = (canvas: { getByRole: (role: "textbox", options: { name: string }) => HTMLElement }, label: string) => canvas.getByRole("textbox", { name: `Quantity of ${label}` })

export const Middle = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "One more Milk sample" }))
    await expect(number(canvas, "Milk sample")).toHaveValue("4")
    await userEvent.click(canvas.getByRole("button", { name: "One less Milk sample" }))
    await userEvent.click(canvas.getByRole("button", { name: "One less Milk sample" }))
    await expect(number(canvas, "Milk sample")).toHaveValue("2")
  },
})
/** At the minimum the minus stays focusable but does nothing. */
export const AtMin = meta.story({
  args: { value: 1, label: "Rice sample" },
  play: async ({ canvas, userEvent }) => {
    const less = canvas.getByRole("button", { name: "One less Rice sample" })
    await expect(less).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(less)
    await expect(number(canvas, "Rice sample")).toHaveValue("1")
  },
})
/** At the maximum the hint is read out ("Only 5 left"). */
export const AtMax = meta.story({
  args: { value: 5, label: "Banana sample" },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText("Only 5 left")).toBeVisible()
    await userEvent.click(canvas.getByRole("button", { name: "One more Banana sample" }))
    await expect(number(canvas, "Banana sample")).toHaveValue("5")
  },
})
/** Min 0: at 1 the minus becomes a remove button with its own name. */
export const RemoveMode = meta.story({
  args: { value: 1, min: 0, label: "Tea sample" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Remove Tea sample from your bag" }))
    await expect(number(canvas, "Tea sample")).toHaveValue("0")
  },
})
/** Saving: aria-busy, and the buttons keep working (the last number wins). */
export const Pending = meta.story({
  args: { value: 2, label: "Bread sample", pending: true },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("group", { name: "Quantity of Bread sample" })).toHaveAttribute("aria-busy", "true")
    await userEvent.click(canvas.getByRole("button", { name: "One more Bread sample" }))
    await expect(number(canvas, "Bread sample")).toHaveValue("3")
  },
})
export const Disabled = meta.story({
  args: { value: 1, label: "Eggs sample", disabled: true },
  play: async ({ canvas }) => {
    await expect(number(canvas, "Eggs sample")).toBeDisabled()
    await expect(canvas.getByRole("button", { name: "One more Eggs sample" })).toBeDisabled()
  },
})
/** Type a number (non-digits are dropped, the limits hold) and step with the arrow keys. */
export const TypeAndArrows = meta.story({
  args: { value: 2, label: "Oil sample" },
  play: async ({ canvas, userEvent }) => {
    const field = number(canvas, "Oil sample")
    await userEvent.clear(field)
    await userEvent.type(field, "4x{Enter}")
    await expect(field).toHaveValue("4")
    await userEvent.keyboard("{ArrowDown}")
    await expect(field).toHaveValue("3")
    await userEvent.clear(field)
    await userEvent.type(field, "99{Enter}")
    await expect(field).toHaveValue("5")
  },
})
