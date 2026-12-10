import preview from "../../../.storybook/preview"
import { expect, waitFor } from "storybook/test"
import type { CategoryNode } from "@/shop/catalogue/categories"
import { category } from "@/shop/testing/fixtures"
import { departmentTree } from "@/shop/testing/shell-fixtures"
import { CategoryBar } from "./CategoryBar"
import { offerLinks } from "./offers"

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
  tags: ["ai-generated"],
  args: { categories: tree, links: offerLinks({ popular: true, packs: true, collections: [{ title: "Christmas Table", handle: "christmas-table" }] }) },
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true, navigation: { pathname: "/" } } },
})

// below 64rem the button opens the sheet (#category-menu); from 64rem the tabbed CategoryMegaMenu takes its place
const phone = { viewport: { value: "mobile2", isRotated: false } }
const wide = { viewport: { value: "desktop", isRotated: false } }

/** The button, the offer row (not the departments again), and the panel behind the button (phone). */
export const Default = meta.story({
  globals: phone,
  play: async ({ canvas }) => {
    const nav = canvas.getByRole("navigation", { name: "Categories" })
    await expect(nav).toBeInTheDocument()
    await expect(canvas.getByRole("button", { name: "Shop by category" })).toHaveAttribute("popovertarget", "category-menu")
    await expect(canvas.getByRole("navigation", { name: "Offers" })).toBeVisible()
  },
})
// both buttons are in the markup and CSS shows one; a stale selector once showed both on a wide screen
const visibleCategoryButtons = (root: HTMLElement) =>
  [...root.querySelectorAll("button")].filter((b) => b.textContent?.includes("Shop by category") && b.checkVisibility())

/** Regression: on a wide screen only the tabbed menu's button shows, not the phone's as well. */
export const OneButtonWide = meta.story({
  globals: wide,
  play: async ({ canvasElement }) => {
    await expect(window.innerWidth).toBeGreaterThanOrEqual(1024)
    const shown = visibleCategoryButtons(canvasElement)
    await expect(shown).toHaveLength(1)
    await expect(shown[0]).not.toHaveAttribute("popovertarget", "category-menu")
  },
})
/** Regression: on a phone only the sheet's button shows. */
export const OneButtonPhone = meta.story({
  globals: phone,
  play: async ({ canvasElement }) => {
    await expect(window.innerWidth).toBeLessThan(1024)
    const shown = visibleCategoryButtons(canvasElement)
    await expect(shown).toHaveLength(1)
    await expect(shown[0]).toHaveAttribute("popovertarget", "category-menu")
  },
})
/** The native popover opens from the button and lists every category with its children (the children are links in the panel; on a phone the panel shows the top level). */
export const PanelOpen = meta.story({
  globals: phone,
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
/** The shop's 12 departments on a wide screen: the button opens the tabbed menu; the row beside it holds the offers. */
export const WideTwelveDepartments = meta.story({
  args: { categories: departmentTree as CategoryNode[] },
  globals: wide,
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("link", { name: "Value packs" })).toHaveAttribute("href", "/packs")
    await userEvent.click(canvas.getByRole("button", { name: "Shop by category" }))
    await waitFor(() => expect(canvas.getByRole("tablist", { name: "Categories" })).toBeVisible())
    await userEvent.click(canvas.getByRole("tab", { name: "Kitchen & Home" }))
    await waitFor(() => expect(canvas.getByRole("link", { name: "Pots, Pans & Kitchen Tools" })).toBeVisible())
  },
})
/** The categories could not be read: the offers still show, with no button that opens an empty panel. */
export const OffersOnly = meta.story({
  args: { categories: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("button", { name: "Shop by category" })).toBeNull()
    await expect(canvas.getByRole("navigation", { name: "Offers" })).toBeVisible()
  },
})
/** Nothing to show at all. */
export const Empty = meta.story({
  args: { categories: [], links: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("navigation")).not.toBeInTheDocument()
  },
})
