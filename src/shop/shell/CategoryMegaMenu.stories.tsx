import preview from "../../../.storybook/preview"
import { expect, waitFor } from "storybook/test"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { CategoryMegaMenu } from "./CategoryMegaMenu"

// From 64rem only; phones use the drawer. The button opens the real popover.
const meta = preview.meta({
  title: "Shell/CategoryMegaMenu",
  component: CategoryMegaMenu,
  args: { categories: shellTree, id: "story-mega" },
  globals: { viewport: { value: "desktop", isRotated: false } },
  decorators: [
    (Story) => (
      <div className="min-h-[40rem] p-6">
        <Story />
      </div>
    ),
  ],
})

export const Closed = meta.story({
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button", { name: "Shop by category" })
    await expect(button).toBeVisible()
    await expect(button).toHaveAttribute("popovertarget", "story-mega")
    await expect(canvas.queryByRole("tab")).toBeNull()
  },
})

/** Click opens the popover on the first top category. */
export const Open = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Shop by category" }))
    // the popover fades in: wait for it to be seen
    await waitFor(() => expect(canvas.getByRole("tablist", { name: "Categories" })).toBeVisible())
    await expect(canvas.getByRole("tab", { name: "Fruit & Vegetables" })).toHaveAttribute("aria-selected", "true")
    await waitFor(() => expect(canvas.getByRole("link", { name: "Fresh fruit" })).toBeVisible())
  },
})

/** Open on the category page the shopper is on: Drinks is chosen. */
export const OpenOnCurrentCategory = meta.story({
  args: { currentHandle: "drinks" },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Shop by category" }))
    await expect(canvas.getByRole("tab", { name: "Drinks" })).toHaveAttribute("aria-selected", "true")
    await waitFor(() => expect(canvas.getByRole("link", { name: "See all Drinks" })).toBeVisible())
  },
})

/** Choose another category inside the open popover, then the button closes it again. */
export const ChooseCategory = meta.story({
  play: async ({ canvas, userEvent }) => {
    const button = canvas.getByRole("button", { name: "Shop by category" })
    await userEvent.click(button)
    await userEvent.click(canvas.getByRole("tab", { name: "Bakery" }))
    await waitFor(() => expect(canvas.getByRole("link", { name: "Biscuits & crackers" })).toBeVisible())
    // the button toggles it (Esc and a click outside are the browser's own light dismiss, which a synthetic key cannot trigger)
    await userEvent.click(button)
    // it fades out, then leaves the accessibility tree
    await waitFor(() => expect(canvas.queryByRole("tablist")).toBeNull())
    await expect(button).toHaveFocus()
  },
})
