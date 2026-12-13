import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Alert } from "./Alert"
import { Button } from "./Button"

// The alerts are boxes inside a page, so the stories sit in a page-width column.
const meta = preview.meta({
  title: "UI/Alert",
  component: Alert,
  args: { tone: "info", children: "Orders placed before 2 pm are packed the same day." },
  argTypes: { tone: { control: "inline-radio", options: ["info", "success", "warning", "error"] } },
  decorators: [
    (Story) => (
      <div className="max-w-3xl">
        <Story />
      </div>
    ),
  ],
})

/** Info and success are polite (role=status): read when the screen reader is free. */
export const Info = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Orders placed before 2 pm are packed the same day.")
  },
})
export const Success = meta.story({
  args: { tone: "success", title: "Order placed", children: "We have your order and will call before delivery." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Order placed")
  },
})
/** Warning and error interrupt (role=alert). */
export const Warning = meta.story({
  args: { tone: "warning", title: "Some items are running low", children: "Only 2 left of Banana sample; you can still order them." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("Some items are running low")
  },
})
export const ErrorWithAction = meta.story({
  name: "Error with action",
  args: {
    tone: "error",
    title: "We could not place your order",
    children: "The shop is having trouble right now. Your bag is safe.",
    action: <Button variant="secondary" size="sm">Try again</Button>,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("We could not place your order")
    await expect(canvas.getByRole("button", { name: "Try again" })).toBeVisible()
  },
})
