import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { FilterChips } from "./FilterChips"

const hrefFor = (next: { inStock: boolean; onSale: boolean }) => `/category/rice?stock=${next.inStock ? 1 : 0}&sale=${next.onSale ? 1 : 0}`

const meta = preview.meta({
  title: "Catalogue/FilterChips",
  component: FilterChips,
  tags: ["ai-generated"],
  args: { value: { inStock: false, onSale: false }, hrefFor },
})

/** Nothing is filtered: both are plain links that switch a filter on. */
export const Off = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "In stock" })).not.toHaveAttribute("aria-current")
  },
})
/** A filter that is on is ticked and marked; its link switches it off and keeps the other as it is. */
export const InStockOn = meta.story({
  args: { value: { inStock: true, onSale: false } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "In stock" })).toHaveAttribute("aria-current", "page")
    await expect(canvas.getByRole("link", { name: "In stock" })).toHaveAttribute("href", "/category/rice?stock=0&sale=0")
  },
})
export const BothOn = meta.story({ args: { value: { inStock: true, onSale: true } } })
/** On a phone the chips scroll sideways. */
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
