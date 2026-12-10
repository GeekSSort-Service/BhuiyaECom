import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { AppBadges } from "./FooterBadges"

// Outlined night-text badges for the charcoal footer: the store's name in words, no store logo.
const meta = preview.meta({
  title: "Shell/AppBadges",
  component: AppBadges,
  args: {
    apps: [
      { store: "Google Play", href: "#apps" },
      { store: "App Store", href: "#apps-ios" },
    ],
  },
  decorators: [
    (Story) => (
      <div className="flex flex-wrap items-center gap-6 bg-night p-5">
        <Story />
      </div>
    ),
  ],
})

export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Get the app" })).toBeVisible()
    await expect(canvas.getByRole("link", { name: /Google Play/ })).toHaveAttribute("href", "#apps")
    await expect(canvas.getByRole("link", { name: /App Store/ })).toHaveAttribute("href", "#apps-ios")
  },
})

export const OneStore = meta.story({ args: { apps: [{ store: "Google Play", href: "#apps" }] } })

/** Nothing without data. */
export const Empty = meta.story({
  args: { apps: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("list")).toBeNull()
  },
})
