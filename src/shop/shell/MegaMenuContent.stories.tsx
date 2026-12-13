import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { MegaMenuContent } from "./MegaMenuContent"

// The inside of the desktop menu on its own, in a frame the size of the popover (an open popover would cover a gallery).
const meta = preview.meta({
  title: "Shell/MegaMenuContent",
  component: MegaMenuContent,
  args: { categories: shellTree },
  globals: { viewport: { value: "desktop", isRotated: false } },
  decorators: [
    (Story) => (
      <div className="h-[30rem] min-w-[52rem] overflow-hidden rounded-xl border border-line bg-card shadow-card">
        <Story />
      </div>
    ),
  ],
})

export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("tab", { name: "Fruit & Vegetables" })).toHaveAttribute("aria-selected", "true")
    await expect(canvas.getByRole("link", { name: "See all Fruit & Vegetables" })).toHaveAttribute("href", "/category/fruit-and-vegetables")
    await expect(canvas.getByRole("link", { name: "Bananas" })).toBeVisible()
  },
})

/** The shopper is on a category page: its top category is chosen first. */
export const OnCurrentCategory = meta.story({
  args: { currentHandle: "drinks" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("tab", { name: "Drinks" })).toHaveAttribute("aria-selected", "true")
    await expect(canvas.getByRole("link", { name: "See all Drinks" })).toBeVisible()
    await expect(canvas.queryByRole("link", { name: "Bananas" })).toBeNull()
  },
})

/** A category with no sub-categories: the panel shows only its See all link. */
export const WithoutSubCategories = meta.story({
  args: { categories: [{ id: "pcat_gift-cards", name: "Gift cards", handle: "gift-cards" }, ...shellTree.slice(0, 2)] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "See all Gift cards" })).toBeVisible()
  },
})

/** A click chooses a category. */
export const ChooseByClick = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("tab", { name: "Drinks" }))
    await expect(canvas.getByRole("tab", { name: "Drinks" })).toHaveAttribute("aria-selected", "true")
    await expect(canvas.getByRole("link", { name: "See all Drinks" })).toBeVisible()
    await expect(canvas.getByRole("link", { name: "Coffee" })).toHaveAttribute("href", "/category/coffee")
  },
})

/** Arrows, Home and End move the focus and the choice with it; Right goes into the links. */
export const ChooseByKeyboard = meta.story({
  play: async ({ canvas, userEvent }) => {
    canvas.getByRole("tab", { name: "Fruit & Vegetables" }).focus()
    await userEvent.keyboard("{ArrowDown}")
    await expect(canvas.getByRole("tab", { name: "Meat & Fish" })).toHaveFocus()
    await expect(canvas.getByRole("tab", { name: "Meat & Fish" })).toHaveAttribute("aria-selected", "true")
    await userEvent.keyboard("{End}")
    await expect(canvas.getByRole("tab", { name: "Household & cleaning" })).toHaveFocus()
    await userEvent.keyboard("{ArrowDown}")
    await expect(canvas.getByRole("tab", { name: "Fruit & Vegetables" })).toHaveFocus()
    await userEvent.keyboard("{ArrowRight}")
    await expect(canvas.getByRole("link", { name: "See all Fruit & Vegetables" })).toHaveFocus()
  },
})
