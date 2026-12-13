import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Breadcrumb } from "./Breadcrumb"

const meta = preview.meta({
  title: "UI/Breadcrumb",
  component: Breadcrumb,
  args: {
    items: [
      { label: "Home", href: "/" },
      { label: "Rice and grains", href: "#breadcrumb" },
      { label: "Basmati rice sample, 5 kg bag", href: "#breadcrumb" },
    ],
  },
})

/** Ancestors as links; the current page is last (ink, bold, aria-current). */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation")).toBeVisible()
    await expect(canvas.getAllByRole("link")).toHaveLength(3)
    await expect(canvas.getByRole("link", { name: "Basmati rice sample, 5 kg bag" })).toHaveAttribute("aria-current", "page")
    await expect(canvas.getByRole("link", { name: "Home" })).not.toHaveAttribute("aria-current")
  },
})
/** A step with no address is plain words; a page with two trails names the landmark. */
export const PlainCurrentStep = meta.story({
  args: {
    label: "Order trail",
    items: [{ label: "Home", href: "/" }, { label: "Your orders", href: "#breadcrumb" }, { label: "Order 1042" }],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation", { name: "Order trail" })).toBeVisible()
    await expect(canvas.getByText("Order 1042")).toHaveAttribute("aria-current", "page")
    await expect(canvas.getAllByRole("link")).toHaveLength(2)
  },
})
