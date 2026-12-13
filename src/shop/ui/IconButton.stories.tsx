import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { IconButton } from "./IconButton"

const meta = preview.meta({
  title: "UI/IconButton",
  component: IconButton,
  args: { label: "Close", icon: "close", onClick: fn() },
  argTypes: { variant: { control: "inline-radio", options: ["quiet", "secondary", "primary"] } },
})

/** 44 x 44, named by its label. */
export const Quiet = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Close" }))
    await expect(args.onClick).toHaveBeenCalledTimes(1)
  },
})
export const Secondary = meta.story({ args: { label: "Remove Rice sample", icon: "trash", variant: "secondary" } })
export const Primary = meta.story({ args: { label: "Add one Rice sample", icon: "plus", variant: "primary" } })
/** A toggle: `pressed` says on or off. */
export const ToggleOn = meta.story({
  args: { label: "Save Rice sample for later", icon: "heart", pressed: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Save Rice sample for later" })).toHaveAttribute("aria-pressed", "true")
  },
})
export const ToggleOff = meta.story({
  args: { label: "Save Milk sample for later", icon: "heart", pressed: false, variant: "secondary" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Save Milk sample for later" })).toHaveAttribute("aria-pressed", "false")
  },
})
export const Disabled = meta.story({
  args: { label: "Next page", icon: "chevron-right", variant: "secondary", disabled: true },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole("button", { name: "Next page" })).toBeDisabled()
    await expect(args.onClick).not.toHaveBeenCalled()
  },
})
