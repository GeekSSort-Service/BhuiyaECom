import preview from "../../../.storybook/preview"
import { expect, waitFor } from "storybook/test"
import type { CategoryNode } from "@/shop/catalogue/categories"
import { category } from "@/shop/testing/fixtures"
import { CategoryBar } from "./CategoryBar"

const tree: CategoryNode[] = [
  category("food", "Food", [category("rice", "Rice"), category("pulses", "Pulses"), category("oil", "Oil")]),
  category("fruit", "Fruit", [category("bananas", "Bananas")]),
  category("fish-meat", "Fish & Meat"),
  category("dairy", "Dairy & Milk"),
  category("baby-care", "Baby Care"),
]

const meta = preview.meta({
  title: "Layout/CategoryBar",
  component: CategoryBar,
  args: { categories: tree },
  parameters: { layout: "fullscreen" },
})

/** The button, the row of top-level links, and the panel behind the button. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    const nav = canvas.getByRole("navigation", { name: "Categories" })
    await expect(nav).toBeInTheDocument()
    await expect(canvas.getByRole("button", { name: "Shop by category" })).toHaveAttribute("popovertarget", "category-menu")
  },
})
/** The native popover opens from the button and lists every category with its children (the children are links in the panel; on a phone the panel shows the top level). */
export const PanelOpen = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Shop by category" }))
    await waitFor(() => expect(canvasElement.querySelector("#category-menu")?.matches(":popover-open")).toBe(true))
    const panel = canvasElement.querySelector<HTMLElement>("#category-menu")!
    // the panel fades in: visible once the transition has run
    await waitFor(() => expect(panel.querySelector("a.category-top")).toBeVisible())
    await expect(canvas.getByRole("link", { name: "Rice" })).toHaveAttribute("href", "/category/rice")
  },
})
export const FewCategories = meta.story({ args: { categories: tree.slice(2, 4) } })
/** Nothing to show: no button that opens an empty panel. */
export const Empty = meta.story({
  args: { categories: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("navigation")).not.toBeInTheDocument()
  },
})
