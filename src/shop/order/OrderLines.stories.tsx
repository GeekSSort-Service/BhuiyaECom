import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { checkoutSummary } from "@/shop/testing/checkout"
import { OrderLines } from "./OrderLines"

const { lines } = checkoutSummary()

const meta = preview.meta({
  title: "Order/OrderLines",
  component: OrderLines,
  args: { lines, currencyCode: "pgk", label: "Items in your order" },
  decorators: [(Story) => <div className="w-full max-w-md"><Story /></div>],
})

/** A picture with the quantity on a badge (said in words for a screen reader), the name, the size, the line total. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("listitem")).toHaveLength(2)
    await expect(canvas.getByText("Quantity 2")).toBeInTheDocument()
  },
})

export const OneLine = meta.story({ args: { lines: [lines[1]!] } })

/** The name takes two lines at most. */
export const LongName = meta.story({
  args: { lines: [{ ...lines[0]!, title: "Rice sample, long grain, polished, in a very large family bag for the whole village and more" }] },
})
