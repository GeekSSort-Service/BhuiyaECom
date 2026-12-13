import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Icon, iconNames } from "./Icon"

const meta = preview.meta({
  title: "UI/Icon",
  component: Icon,
  args: { name: "bag" },
  argTypes: { name: { control: "select", options: iconNames } },
})

/** Decorative: the drawing is hidden from screen readers, the words next to it carry the meaning. */
export const Default = meta.story({
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("svg")).toHaveAttribute("aria-hidden", "true")
  },
})
export const Large = meta.story({ args: { size: 48 } })
/** Every drawn icon, with its name. */
export const AllIcons = meta.story({
  render: () => (
    <ul role="list" className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-4 text-ink">
      {iconNames.map((name) => (
        <li key={name} className="flex flex-col items-center gap-1.5 text-center text-xs font-semibold">
          <Icon name={name} size={28} />
          {name}
        </li>
      ))}
    </ul>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("listitem")).toHaveLength(iconNames.length)
  },
})
