import { useState } from "react"
import preview from "../../../.storybook/preview"
import { expect, fn, waitFor } from "storybook/test"
import { shellTree } from "@/shop/testing/shell-fixtures"
import { Button } from "@/shop/ui/Button"
import { CategoryDrawer } from "./CategoryDrawer"

// A sheet from the start edge (a modal <dialog>) holding the drill-down list; phones use it, the desktop has the mega menu.
const meta = preview.meta({
  title: "Shell/CategoryDrawer",
  component: CategoryDrawer,
  args: { open: true, onClose: fn(), categories: shellTree },
  globals: { viewport: { value: "mobile2", isRotated: false } },
})

/** Open at the top level. */
export const Open = meta.story({
  play: async ({ canvas }) => {
    const dialog = canvas.getByRole("dialog", { name: "Shop by category" })
    await expect(dialog).toHaveAttribute("data-side", "start")
    // the sheet slides and fades in: wait for it to be seen
    await waitFor(() => expect(canvas.getByRole("heading", { level: 2, name: "All categories" })).toBeVisible())
  },
})

/** The button owns the state, as the phone's bottom bar does: open, drill in, close with the sheet's button. */
export const OpenedFromButton = meta.story({
  args: { open: false },
  render: function Render(args) {
    const [open, setOpen] = useState(false)
    return (
      <div className="p-4">
        <Button variant="secondary" icon="chevron-right" onClick={() => setOpen(true)}>
          Open the category drawer
        </Button>
        <CategoryDrawer {...args} open={open} onClose={() => setOpen(false)} />
      </div>
    )
  },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.queryByRole("dialog")).toBeNull()
    await userEvent.click(canvas.getByRole("button", { name: "Open the category drawer" }))
    const dialog = await canvas.findByRole("dialog", { name: "Shop by category" })
    await userEvent.click(canvas.getByRole("button", { name: /^Drinks/ }))
    await expect(canvas.getByRole("heading", { level: 2, name: "Drinks" })).toBeInTheDocument()
    await expect(canvas.getByRole("link", { name: "See all Drinks" })).toHaveAttribute("href", "/category/drinks")
    await userEvent.click(canvas.getByRole("button", { name: "Close" }))
    await waitFor(() => expect(dialog).not.toBeVisible())
  },
})

/** Drill down to the third level and back; each Back puts the focus on the row it came from. */
export const DrillDown = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Fruit & Vegetables/ }))
    await expect(canvas.getByRole("button", { name: "Back to All categories" })).toHaveFocus()
    await expect(canvas.getByRole("status")).toHaveTextContent("Fruit & Vegetables, 4 sub-categories")
    await userEvent.click(canvas.getByRole("button", { name: /^Fresh fruit/ }))
    await expect(canvas.getByRole("link", { name: "Bananas" })).toHaveAttribute("href", "/category/bananas")
    await userEvent.click(canvas.getByRole("button", { name: "Back to Fruit & Vegetables" }))
    await expect(canvas.getByRole("button", { name: /^Fresh fruit/ })).toHaveFocus()
    await userEvent.click(canvas.getByRole("button", { name: "Back to All categories" }))
    await expect(canvas.getByRole("button", { name: /^Fruit & Vegetables/ })).toHaveFocus()
  },
})
