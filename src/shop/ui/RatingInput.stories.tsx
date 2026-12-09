import { useState } from "react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { RatingInput } from "./Rating"

const meta = preview.meta({
  title: "UI/RatingInput",
  component: RatingInput,
  args: { legend: "Your rating", name: "rating" },
})

/** Five real radios; a tap picks, the arrow keys move. */
export const Empty = meta.story({
  play: async ({ canvas, userEvent }) => {
    const four = canvas.getByRole("radio", { name: "4 stars" })
    await userEvent.click(four)
    await expect(four).toBeChecked()
    await userEvent.keyboard("{ArrowRight}")
    await expect(canvas.getByRole("radio", { name: "5 stars" })).toBeChecked()
  },
})
export const Picked = meta.story({
  args: { defaultValue: 4 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radio", { name: "4 stars" })).toBeChecked()
  },
})
export const WithError = meta.story({
  args: { required: true, error: "Choose a rating" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radio", { name: "1 star" })).toBeInvalid()
    await expect(canvas.getByText("Choose a rating")).toBeVisible()
  },
})
/** Held by the caller with `value` and `onChange`. */
export const Controlled = meta.story({
  render: function Render(args) {
    const [value, setValue] = useState(2)
    return <RatingInput {...args} value={value} onChange={setValue} />
  },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("radio", { name: "2 stars" })).toBeChecked()
    await userEvent.click(canvas.getByRole("radio", { name: "5 stars" }))
    await expect(canvas.getByRole("radio", { name: "5 stars" })).toBeChecked()
  },
})
