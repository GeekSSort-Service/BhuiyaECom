import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { CategoryBrowser } from "./CategoryBrowser"

// The drill-down list the phone drawer holds, shown on its own in a card.
const meta = preview.meta({
  title: "Shell/CategoryBrowser",
  component: CategoryBrowser,
  args: { categories: shellTree.slice(0, 6) },
  globals: { viewport: { value: "mobile2", isRotated: false } },
  decorators: [
    (Story) => (
      <div className="w-full max-w-sm rounded-xl border border-line bg-card p-4 shadow-card">
        <Story />
      </div>
    ),
  ],
})

export const TopLevel = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "All categories" })).toBeVisible()
    await expect(canvas.getByRole("button", { name: /^Fruit & Vegetables/ })).toBeVisible()
  },
})

/** A category with no sub-categories is a plain link. */
export const LeafCategory = meta.story({
  args: { categories: [...shellTree.slice(0, 2), { id: "x", name: "Gift cards", handle: "gift-cards" }] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Gift cards" })).toHaveAttribute("href", "/category/gift-cards")
  },
})

export const Drilled = meta.story({
  args: { categories: shellTree, initialPath: ["fruit-and-vegetables"] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Fruit & Vegetables" })).toBeVisible()
    await expect(canvas.getByRole("button", { name: "Back to All categories" })).toBeVisible()
    await expect(canvas.getByRole("link", { name: "See all Fruit & Vegetables" })).toBeVisible()
  },
})

export const ThirdLevel = meta.story({
  args: { categories: shellTree, initialPath: ["fruit-and-vegetables", "fresh-fruit"] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Bananas" })).toHaveAttribute("href", "/category/bananas")
    await expect(canvas.getByRole("button", { name: "Back to Fruit & Vegetables" })).toBeVisible()
  },
})

/** Down two levels and back: a new level puts the focus on its Back button, Back puts it on the row it came from. */
export const DrillDownAndBack = meta.story({
  args: { categories: shellTree },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Fruit & Vegetables/ }))
    await expect(canvas.getByRole("button", { name: "Back to All categories" })).toHaveFocus()
    await expect(canvas.getByRole("status")).toHaveTextContent("Fruit & Vegetables, 4 sub-categories")
    await userEvent.click(canvas.getByRole("button", { name: /^Fresh fruit/ }))
    await expect(canvas.getByRole("link", { name: "Bananas" })).toBeVisible()
    await userEvent.click(canvas.getByRole("button", { name: "Back to Fruit & Vegetables" }))
    await expect(canvas.getByRole("button", { name: /^Fresh fruit/ })).toHaveFocus()
    await userEvent.click(canvas.getByRole("button", { name: "Back to All categories" }))
    await expect(canvas.getByRole("button", { name: /^Fruit & Vegetables/ })).toHaveFocus()
  },
})
