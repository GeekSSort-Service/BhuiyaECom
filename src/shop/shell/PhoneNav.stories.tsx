import preview from "../../../.storybook/preview"
import { expect, waitFor } from "storybook/test"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { PhoneNav } from "./PhoneNav"

// The shop layout's one island: the bottom bar and the category drawer it opens.
const meta = preview.meta({
  title: "Shell/PhoneNav",
  component: PhoneNav,
  args: { categories: shellTree, bagHref: "#bag" },
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "mobile2", isRotated: false } },
})

export const Default = meta.story({
  args: { current: "home" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation", { name: "Shop" })).toBeVisible()
    await expect(canvas.queryByRole("dialog")).toBeNull()
  },
})

export const WithBag = meta.story({ args: { current: "bag", bagCount: 3 } })

/** Categories opens the drawer, a category drills in, and closing it puts the focus back on Categories. */
export const OpenDrawer = meta.story({
  args: { current: "home" },
  play: async ({ canvas, userEvent }) => {
    const categories = canvas.getByRole("button", { name: "Categories" })
    await userEvent.click(categories)
    const dialog = await canvas.findByRole("dialog", { name: "Shop by category" })
    await expect(categories).toHaveAttribute("aria-expanded", "true")
    await userEvent.click(canvas.getByRole("button", { name: /^Rice & Pantry/ }))
    await expect(canvas.getByRole("link", { name: "Noodles" })).toHaveAttribute("href", "/category/noodles")
    await userEvent.click(canvas.getByRole("button", { name: "Close" }))
    await waitFor(() => expect(dialog).not.toBeVisible())
    await waitFor(() => expect(categories).toHaveAttribute("aria-expanded", "false"))
    await expect(categories).toHaveFocus()
  },
})
