import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { OrderUnavailable } from "./OrderConfirmation"

const meta = preview.meta({
  title: "Order/OrderUnavailable",
  component: OrderUnavailable,
  args: { trackHref: "#track" },
})

/** This browser may not see the order: it never says whether the order exists, and offers tracking. */
export const NoAccess = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /Track/ })).toBeVisible()
  },
})
