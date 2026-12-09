import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { TopBar } from "./TopBar"

// From 48rem, above the header. Each slot is left out when there is no data.
const meta = preview.meta({
  title: "Shell/TopBar",
  component: TopBar,
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "desktop", isRotated: false } },
})

export const Full = meta.story({
  args: { deliveryArea: "Sample area", phone: { label: "7000 0000", href: "tel:+67570000000" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("region", { name: "Shop information" })).toBeVisible()
    await expect(canvas.getByText("Sample area")).toBeVisible()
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

export const DeliveryAreaOnly = meta.story({ args: { deliveryArea: "Port Moresby" } })

export const PhoneOnly = meta.story({ args: { phone: { label: "7000 0000", href: "tel:+67570000000" } } })

/** Hidden on a phone, where the header and the bottom bar carry these. */
export const HiddenOnPhone = meta.story({
  args: { deliveryArea: "Sample area", phone: { label: "7000 0000", href: "tel:+67570000000" } },
  globals: { viewport: { value: "mobile2", isRotated: false } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("region")).toBeNull()
  },
})
