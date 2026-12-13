import { useState } from "react"
import preview from "../../../.storybook/preview"
import { expect, fn, waitFor } from "storybook/test"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { CategoryDrawer } from "./CategoryDrawer"
import { MobileBottomNav } from "./MobileBottomNav"

// Fixed at the foot under 48rem, so every story is at phone width. The bag link points at a harmless hash.
const meta = preview.meta({
  title: "Shell/MobileBottomNav",
  component: MobileBottomNav,
  args: { onCategories: fn(), bagHref: "#bag" },
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "mobile2", isRotated: false } },
})

export const HomeCurrent = meta.story({
  args: { current: "home" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page")
    await expect(canvas.getByRole("link", { name: "Search" })).not.toHaveAttribute("aria-current")
  },
})

/** A bag count is part of the Bag link's name, not only a badge. */
export const SearchCurrentWithBag = meta.story({
  args: { current: "search", bagCount: 3 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Search" })).toHaveAttribute("aria-current", "page")
    await expect(canvas.getByRole("link", { name: /^Bag\s*, 3 items/ })).toBeVisible()
  },
})

/** Counts above 99 show as 99+. */
export const AccountWithManyInBag = meta.story({
  args: { current: "account", bagCount: 120 },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Account" })).toHaveAttribute("aria-current", "page")
    await expect(canvas.getByText("99+")).toBeVisible()
  },
})

export const BagCurrent = meta.story({ args: { current: "bag", bagCount: 1 } })

/** The drawer is open: the Categories button says so. */
export const CategoriesOpen = meta.story({
  args: { categoriesOpen: true },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Categories" })).toHaveAttribute("aria-expanded", "true")
  },
})

/** Pressing Categories calls the opener. */
export const CategoriesPressed = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Categories" }))
    await expect(args.onCategories).toHaveBeenCalledOnce()
  },
})

/** Categories opens the real drawer, as the gallery's demo did. */
export const OpensTheDrawer = meta.story({
  render: function Render(args) {
    const [open, setOpen] = useState(false)
    return (
      <>
        <MobileBottomNav {...args} onCategories={() => setOpen(true)} categoriesOpen={open} />
        <CategoryDrawer open={open} onClose={() => setOpen(false)} categories={shellTree} />
      </>
    )
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Categories" }))
    const dialog = await canvas.findByRole("dialog", { name: "Shop by category" })
    await waitFor(() => expect(dialog).toBeVisible())
    await expect(canvas.getByRole("button", { name: /^Drinks/ })).toBeInTheDocument()
  },
})

/** While a text field has the focus the phone keyboard is up: the bar slides away and is inert. */
export const SlidesAwayWhileTyping = meta.story({
  args: { current: "search" },
  decorators: [
    (Story) => (
      <>
        <div className="p-4">
          <label className="grid gap-1 text-sm font-semibold">
            Search the shop
            <input type="search" className="min-h-11 rounded-md border border-line-strong px-3" />
          </label>
        </div>
        <Story />
      </>
    ),
  ],
  play: async ({ canvas, canvasElement, userEvent }) => {
    const bar = canvasElement.querySelector("[data-bottom-nav]") as HTMLElement
    await expect(bar).not.toHaveAttribute("data-keyboard")
    const field = canvas.getByRole("searchbox", { name: "Search the shop" })
    await userEvent.click(field)
    await expect(bar).toHaveAttribute("data-keyboard", "open")
    await expect(bar).toHaveAttribute("inert")
    // leaving the field brings the bar back
    field.blur()
    await waitFor(() => expect(bar).not.toHaveAttribute("data-keyboard"))
    await expect(bar).not.toHaveAttribute("inert")
  },
})
