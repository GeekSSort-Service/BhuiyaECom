import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { FloatingHelp } from "./FloatingHelp"

// A floating link at the bottom end: an icon on a phone, icon and words from 48rem. Nothing until the owner gives a channel.
const meta = preview.meta({
  title: "Shell/FloatingHelp",
  component: FloatingHelp,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <div className="min-h-64">
        <Story />
      </div>
    ),
  ],
})

/** A chat link opens a new tab and says so. */
export const ChatLink = meta.story({
  args: { href: "https://example.com/chat" },
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ canvas }) => {
    const link = canvas.getByRole("link", { name: /Need help\?/ })
    await expect(link).toHaveAccessibleName("Need help? (opens in a new tab)")
    await expect(link).toHaveAttribute("target", "_blank")
    await expect(link).toHaveAttribute("rel", "noopener noreferrer")
  },
})

export const PhoneLink = meta.story({
  args: { href: "tel:+67570000000", label: "Call the shop" },
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ canvas }) => {
    const link = canvas.getByRole("link", { name: "Call the shop" })
    await expect(link).toHaveAttribute("href", "tel:+67570000000")
    await expect(link).not.toHaveAttribute("target")
  },
})

/** On a phone: an icon, still named for a screen reader. */
export const OnPhone = meta.story({
  args: { href: "https://example.com/chat" },
  globals: { viewport: { value: "mobile2", isRotated: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /Need help\?/ })).toBeVisible()
  },
})

/** No channel given: nothing is shown. */
export const NoChannel = meta.story({
  args: { href: null },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("link")).toBeNull()
  },
})
