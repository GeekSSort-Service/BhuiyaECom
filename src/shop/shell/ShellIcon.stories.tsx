import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ShellIcon, type ShellIconName } from "./ShellIcon"

const names: ShellIconName[] = ["home", "grid", "user", "pin", "phone", "chat", "arrow-up", "menu", "expand", "device", "cash", "mail", "clock", "parcel", "arrow-out"]

const meta = preview.meta({
  component: ShellIcon,
  tags: ["ai-generated"],
  args: { name: "pin" },
  argTypes: { name: { control: "select", options: names } },
})

export const Default = meta.story({
  play: async ({ canvasElement }) => {
    // icons are decorative: hidden from screen readers, the words beside them say what they mean
    await expect(canvasElement.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  },
})

export const Large = meta.story({ args: { name: "cash", size: 48 } })

export const AllIcons = meta.story({
  render: () => (
    <ul className="grid max-w-xl grid-cols-4 gap-4 text-ink">
      {names.map((name) => (
        <li key={name} className="grid place-items-center gap-1 rounded-lg border border-line bg-card p-3 text-xs text-muted">
          <ShellIcon name={name} size={28} className="text-ink" />
          {name}
        </li>
      ))}
    </ul>
  ),
})
