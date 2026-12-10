import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { orderView } from "@/shop/testing/checkout"
import { OrderConfirmation } from "./OrderConfirmation"

// titleAs h2 and local hrefs: the story is not its own page.
const meta = preview.meta({
  title: "Order/OrderConfirmation",
  component: OrderConfirmation,
  parameters: { layout: "fullscreen" },
  args: { order: orderView(), timeZone: "Pacific/Port_Moresby", titleAs: "h2", shopHref: "#shop", trackHref: "#track" },
  decorators: [(Story) => <div className="mx-auto w-full max-w-5xl p-4"><Story /></div>],
})

/** Placed: thanks by first name, the number to copy, print, what happens next (masked phone), items, totals, delivery details. */
export const Placed = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: /Thank you, Mere/ })).toBeVisible()
    await expect(canvas.getByText("1042")).toBeVisible()
    await expect(canvas.getByRole("list", { name: "Your items" })).toBeVisible()
    await expect(canvas.getByRole("link", { name: /Track/ })).toBeVisible()
  },
})

/** No first name on the order: a thanks without one. */
export const NoName = meta.story({ args: { order: orderView({ firstName: "" }) } })

/** Cancelled: plain words, no promises, no tracking link. */
export const Cancelled = meta.story({
  args: { order: orderView({ status: "cancelled", phoneMasked: null }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { name: /cancelled/i })).toBeVisible()
    await expect(canvas.queryByRole("link", { name: /Track/ })).not.toBeInTheDocument()
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
