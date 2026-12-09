import preview from "../../../.storybook/preview"
import { Button } from "./Button"

const meta = preview.meta({
  title: "UI/Button",
  component: Button,
  args: { children: "Add to bag" },
  argTypes: { variant: { control: "inline-radio", options: ["primary", "secondary", "quiet"] }, size: { control: "inline-radio", options: ["md", "sm"] } },
})

export const Primary = meta.story({ args: { variant: "primary" } })
export const Secondary = meta.story({ args: { variant: "secondary" } })
export const Quiet = meta.story({ args: { variant: "quiet" } })
export const Small = meta.story({ args: { size: "sm" } })
export const WithIcon = meta.story({ args: { icon: "plus" } })
export const Disabled = meta.story({ args: { disabled: true } })
/** Busy: keeps its focus and name, says aria-busy, ignores presses. */
export const Pending = meta.story({ args: { pending: true } })
export const AsLink = meta.story({ args: { href: "/store", children: "See all", iconEnd: "chevron-right" } })
