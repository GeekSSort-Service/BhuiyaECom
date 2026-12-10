import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { TopBar } from "./TopBar"

// Above the header. Each slot is left out when there is no data; a phone gets only the delivery control. The control here is a
// stand-in: its own states are in Location/DeliveryLocation.
const sample = (area: string) => <span>Delivering to {area}</span>
const meta = preview.meta({
  title: "Shell/TopBar",
  component: TopBar,
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "desktop", isRotated: false } },
})

export const Full = meta.story({
  args: { delivery: sample("Sample area"), phone: { label: "7000 0000", href: "tel:+67570000000" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Shop information" })).toBeVisible()
    await expect(canvas.getByText("Delivering to Sample area")).toBeVisible()
    await expect(canvas.getByRole("link", { name: /7000 0000/ })).toHaveAttribute("href", "tel:+67570000000")
    await expect(canvas.getByRole("link", { name: "Track order" })).toHaveAttribute("href", "/track")
    await expect(canvas.getByRole("link", { name: "Help" })).toHaveAttribute("href", "/contact")
  },
})

/** No delivery area and no help-line yet: only Track order and Help remain. */
export const Bare = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(/Deliver/i)).toBeNull()
    await expect(canvas.queryByRole("link", { name: /Call/ })).toBeNull()
    await expect(canvas.getByRole("link", { name: "Track order" })).toBeVisible()
  },
})

export const DeliveryAreaOnly = meta.story({ args: { delivery: sample("Port Moresby") } })

export const PhoneOnly = meta.story({ args: { phone: { label: "7000 0000", href: "tel:+67570000000" } } })

/** On a phone only the delivery control stays; the header and the bottom bar carry the links. */
export const OnPhone = meta.story({
  args: { delivery: sample("Sample area"), phone: { label: "7000 0000", href: "tel:+67570000000" } },
  globals: { viewport: { value: "mobile2", isRotated: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Delivering to Sample area")).toBeVisible()
    await expect(canvas.queryByRole("link")).toBeNull()
  },
})
