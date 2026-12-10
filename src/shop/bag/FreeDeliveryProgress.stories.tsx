import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { FreeDeliveryProgress } from "./FreeDeliveryProgress"

const meta = preview.meta({
  title: "Bag/FreeDeliveryProgress",
  component: FreeDeliveryProgress,
  tags: ["ai-generated"],
  args: { leftMinor: 3500, freeOverMinor: 10_000, currencyCode: "pgk" },
  decorators: [(Story) => <div className="w-full max-w-sm"><Story /></div>],
})

/** On the way: how much more, and the bar. */
export const OnTheWay = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Add K35.00 more for free delivery")).toBeVisible()
    await expect(canvas.getByRole("progressbar", { name: "Toward free delivery" })).toBeVisible()
  },
})

export const AlmostThere = meta.story({ args: { leftMinor: 250 } })

/** Reached: delivery is free. */
export const Free = meta.story({
  args: { leftMinor: 0 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Delivery is free")).toBeVisible()
  },
})
