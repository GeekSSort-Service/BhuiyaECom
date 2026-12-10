import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { StockFilter } from "./StockFilter"

const meta = preview.meta({
  title: "Catalogue/StockFilter",
  component: StockFilter,
  tags: ["ai-generated"],
  args: { inStock: false, href: "/deals?stock=1" },
})

/** Off: a plain link that switches the filter on. */
export const Off = meta.story({
  play: async ({ canvas }) => {
    const link = canvas.getByRole("link", { name: "In stock" })
    await expect(link).not.toHaveAttribute("aria-current")
    await expect(link).toHaveAttribute("href", "/deals?stock=1")
    await expect(canvas.getByRole("navigation", { name: "Show only" })).toBeInTheDocument()
  },
})
/** On: ticked and marked; its link switches it off. */
export const On = meta.story({
  args: { inStock: true, href: "/deals" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "In stock" })).toHaveAttribute("aria-current", "page")
  },
})
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
