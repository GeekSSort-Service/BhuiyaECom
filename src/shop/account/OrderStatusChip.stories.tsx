import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { OrderStatusChip } from "./OrderStatusChip"

const meta = preview.meta({
  title: "Account/OrderStatusChip",
  component: OrderStatusChip,
  tags: ["ai-generated"],
  args: { status: "placed" },
})

export const Placed = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Placed")).toBeVisible()
  },
})
export const Confirmed = meta.story({ args: { status: "confirmed" } })
export const OnTheWay = meta.story({ args: { status: "on_the_way" } })
export const Delivered = meta.story({ args: { status: "delivered" } })
export const Cancelled = meta.story({ args: { status: "cancelled" } })
