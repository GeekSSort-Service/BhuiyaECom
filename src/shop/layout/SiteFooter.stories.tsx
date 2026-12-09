import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { SiteFooter } from "./SiteFooter"

const meta = preview.meta({
  title: "Layout/SiteFooter",
  component: SiteFooter,
  parameters: { layout: "fullscreen" },
})

export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("contentinfo")).toBeInTheDocument()
    await expect(canvas.getByRole("link", { name: "Staff sign-in" })).toHaveAttribute("href", "/admin")
  },
})
