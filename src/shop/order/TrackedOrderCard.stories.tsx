import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { trackedOrder } from "@/shop/testing/checkout"
import { TrackedOrderCard } from "./TrackedOrderCard"

const meta = preview.meta({
  title: "Order/TrackedOrderCard",
  component: TrackedOrderCard,
  args: { order: trackedOrder(), timeZone: "Pacific/Port_Moresby" },
  decorators: [(Story) => <div className="w-full max-w-3xl"><Story /></div>],
})

/** Whose and where (first name and town only), the total, the progress and the items. */
export const Found = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: "Order #1042 for Mere, Port Moresby" })).toBeVisible()
    await expect(canvas.getByRole("list", { name: "Order progress" })).toBeVisible()
  },
})

export const WithCourier = meta.story({ args: { order: trackedOrder({ courier: { name: "Sample riders", trackingCode: "SR-1042", trackingUrl: null } }) } })

export const WithCourierLink = meta.story({
  args: { order: trackedOrder({ courier: { name: "Sample riders", trackingCode: "SR-1042", trackingUrl: "https://example.com/track/SR-1042" } }) },
})

export const Cancelled = meta.story({ args: { order: trackedOrder({ cancelled: true }) } })
