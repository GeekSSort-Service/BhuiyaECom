import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { StockNotice } from "./StockNotice"

const meta = preview.meta({
  title: "UI/StockNotice",
  component: StockNotice,
  args: { state: "in" },
})

export const InStock = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("In stock")).toBeVisible()
  },
})
/** The count comes from the server. */
export const LowStock = meta.story({
  args: { state: "low", left: 3 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Only 3 left")).toBeVisible()
  },
})
export const SoldOut = meta.story({
  args: { state: "out" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Sold out")).toBeVisible()
  },
})
