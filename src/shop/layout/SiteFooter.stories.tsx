import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { SiteFooter } from "./SiteFooter"

const meta = preview.meta({
  title: "Layout/SiteFooter",
  component: SiteFooter,
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
})

// No legal page is published: no Legal nav.
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("contentinfo")).toBeInTheDocument()
    await expect(canvas.getByRole("link", { name: "Staff sign-in" })).toHaveAttribute("href", "/admin")
    await expect(canvas.getByRole("link", { name: "Help centre" })).toHaveAttribute("href", "/help")
    await expect(canvas.getByRole("link", { name: "Where we deliver" })).toHaveAttribute("href", "/coverage")
    await expect(canvas.queryByRole("navigation", { name: "Legal" })).toBeNull()
  },
})

// The owner's legal pages that are published: a Legal nav in the bottom row.
export const WithLegalLinks = meta.story({
  args: { legalPages: ["terms", "privacy", "returns", "delivery-policy"] },
  play: async ({ canvas }) => {
    const legal = canvas.getByRole("navigation", { name: "Legal" })
    await expect(legal.querySelectorAll("a")).toHaveLength(4)
    await expect(canvas.getByRole("link", { name: "Terms and conditions" })).toHaveAttribute("href", "/pages/terms")
    await expect(canvas.getByRole("link", { name: "Delivery policy" })).toHaveAttribute("href", "/pages/delivery-policy")
  },
})

export const OneLegalLink = meta.story({
  args: { legalPages: ["privacy"] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation", { name: "Legal" })).toBeInTheDocument()
    await expect(canvas.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/pages/privacy")
    await expect(canvas.queryByRole("link", { name: "Terms and conditions" })).toBeNull()
  },
})
