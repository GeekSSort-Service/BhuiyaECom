import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { EmptyShelf } from "./EmptyShelf"

// An empty category page (a department the owner keeps while it is still being stocked).
const meta = preview.meta({
  title: "Catalogue/EmptyShelf",
  component: EmptyShelf,
  tags: ["ai-generated"],
  args: { text: "No products in this category yet." },
})

export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No products in this category yet.")).toBeVisible()
    await expect(canvas.getByRole("link", { name: "See all categories" })).toHaveAttribute("href", "/category")
    await expect(canvas.getByRole("link", { name: "Back to the home page" })).toHaveAttribute("href", "/")
  },
})

/** On a phone the two links stack when they do not fit side by side. */
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
