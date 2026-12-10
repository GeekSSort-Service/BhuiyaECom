import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { SortChips } from "./SortChips"

const hrefFor = (key: string) => (key === "newest" ? "/category/rice" : `/category/rice?sort=${key}`)

const meta = preview.meta({
  title: "Catalogue/SortChips",
  component: SortChips,
  tags: ["ai-generated"],
  args: { current: "newest", hrefFor },
})

/** The default order: no ?sort= on its address. */
export const Newest = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Newest" })).toHaveAttribute("aria-current", "page")
  },
})
/** A price order is ticked and marked; each choice is its own address. */
export const PriceLowToHigh = meta.story({
  args: { current: "price-low" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Price: low to high" })).toHaveAttribute("aria-current", "page")
    await expect(canvas.getByRole("link", { name: "Price: high to low" })).toHaveAttribute("href", "/category/rice?sort=price-high")
  },
})
/** On a phone the chips scroll sideways. */
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
