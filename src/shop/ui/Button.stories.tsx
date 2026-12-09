import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./Button"

const meta = preview.meta({
  title: "UI/Button",
  component: Button,
  args: { children: "Add to bag" },
  argTypes: { variant: { control: "inline-radio", options: ["primary", "secondary", "quiet"] }, size: { control: "inline-radio", options: ["md", "sm"] } },
})

export const Primary = meta.story({
  args: { variant: "primary", onClick: fn() },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add to bag" }))
    await expect(args.onClick).toHaveBeenCalledTimes(1)
  },
})
export const Secondary = meta.story({ args: { variant: "secondary" } })
export const Quiet = meta.story({ args: { variant: "quiet" } })
/** Small looks 36 px tall; a transparent strip keeps the touch target at 44 px. */
export const Small = meta.story({ args: { size: "sm" } })
export const SmallSecondary = meta.story({ args: { size: "sm", variant: "secondary" } })
export const SmallQuiet = meta.story({ args: { size: "sm", variant: "quiet" } })
export const WithIcon = meta.story({ args: { icon: "plus" } })
export const SecondaryWithIcon = meta.story({ args: { icon: "plus", variant: "secondary" } })
export const QuietWithIcon = meta.story({ args: { icon: "plus", variant: "quiet" } })
export const Disabled = meta.story({
  args: { disabled: true, onClick: fn() },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByRole("button", { name: "Add to bag" })).toBeDisabled()
    await expect(args.onClick).not.toHaveBeenCalled()
  },
})
export const SecondaryDisabled = meta.story({ args: { variant: "secondary", disabled: true } })
export const QuietDisabled = meta.story({ args: { variant: "quiet", disabled: true } })
/** Busy: keeps its focus and name, says aria-busy, ignores presses. */
export const Pending = meta.story({
  args: { pending: true, onClick: fn() },
  play: async ({ canvas, userEvent, args }) => {
    const button = canvas.getByRole("button", { name: "Add to bag" })
    await expect(button).toHaveAttribute("aria-busy", "true")
    await userEvent.click(button)
    await expect(args.onClick).not.toHaveBeenCalled()
  },
})
export const SecondaryPending = meta.story({ args: { variant: "secondary", pending: true } })
export const QuietPending = meta.story({ args: { variant: "quiet", pending: true } })
export const AsLink = meta.story({
  args: { href: "/store", children: "See all", iconEnd: "chevron-right" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "See all" })).toHaveAttribute("href", "/store")
  },
})
export const SmallLink = meta.story({ args: { href: "/store", children: "See all", iconEnd: "chevron-right", size: "sm", variant: "secondary" } })
/** The card's Add to bag fills its container. */
export const FullWidth = meta.story({
  args: { full: true, icon: "bag" },
  decorators: [
    (Story) => (
      <div className="w-64">
        <Story />
      </div>
    ),
  ],
})
export const FullWidthPending = meta.story({
  args: { full: true, pending: true },
  decorators: [
    (Story) => (
      <div className="w-64">
        <Story />
      </div>
    ),
  ],
})
/** className override on the tangerine bar: espresso fill, ink focus ring. */
export const OnTangerineBar = meta.story({
  args: { children: "Sign in", className: "bg-ink text-white shadow-none not-disabled:not-aria-busy:hover:bg-night focus-visible:outline-ink" },
  decorators: [
    (Story) => (
      <div className="flex gap-3 rounded-xl bg-brand p-4">
        <Story />
        <Button variant="secondary" className="border-transparent focus-visible:outline-ink">Delivery slot</Button>
      </div>
    ),
  ],
})
