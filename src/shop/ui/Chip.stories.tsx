import { useState } from "react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Chip, ChipLink } from "./Chip"

/** Filter chips that switch on and off. */
function ChipToggles({ labels, on }: { labels: string[]; on: string[] }) {
  const [chosen, setChosen] = useState(new Set(on))
  const toggle = (label: string) =>
    setChosen((now) => {
      const next = new Set(now)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  return (
    <div className="flex flex-wrap gap-1">
      {labels.map((label) => (
        <Chip key={label} pressed={chosen.has(label)} onClick={() => toggle(label)}>
          {label}
        </Chip>
      ))}
    </div>
  )
}

const meta = preview.meta({
  title: "UI/Chip",
  component: Chip,
  args: { children: "Organic" },
})

export const Off = meta.story({ args: { pressed: false } })
/** Chosen = tangerine fill, a tick and bold words. */
export const On = meta.story({ args: { pressed: true } })
/** No `pressed`: a plain action chip, not a toggle. */
export const PlainAction = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Organic" })).not.toHaveAttribute("aria-pressed")
  },
})
/** Filter chips (toggle buttons): press them. */
export const Toggles = meta.story({
  render: () => <ChipToggles labels={["Organic", "On sale", "Local", "Gluten free"]} on={["On sale"]} />,
  play: async ({ canvas, userEvent }) => {
    const onSale = canvas.getByRole("button", { name: "On sale" })
    const organic = canvas.getByRole("button", { name: "Organic" })
    await expect(onSale).toHaveAttribute("aria-pressed", "true")
    await expect(organic).toHaveAttribute("aria-pressed", "false")
    await userEvent.click(organic)
    await expect(organic).toHaveAttribute("aria-pressed", "true")
    await userEvent.click(onSale)
    await expect(onSale).toHaveAttribute("aria-pressed", "false")
  },
})
/** Category chips (links): the current page is marked. */
export const Links = meta.story({
  render: () => (
    <nav aria-label="Sample categories" className="flex flex-wrap gap-1">
      <ChipLink href="#chips" current>All</ChipLink>
      <ChipLink href="#chips">Rice</ChipLink>
      <ChipLink href="#chips">Oil</ChipLink>
      <ChipLink href="#chips">Fresh fish</ChipLink>
    </nav>
  ),
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "All" })).toHaveAttribute("aria-current", "page")
    await expect(canvas.getByRole("link", { name: "Rice" })).not.toHaveAttribute("aria-current")
  },
})
