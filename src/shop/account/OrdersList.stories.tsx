import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { sampleOrders } from "./fixtures"
import { OrdersList } from "./OrdersList"

const meta = preview.meta({
  title: "Account/OrdersList",
  component: OrdersList,
  tags: ["ai-generated"],
  args: { view: { kind: "ready", orders: sampleOrders }, timeZone: "Pacific/Port_Moresby", onRetry: fn() },
  decorators: [(Story) => <div className="w-full max-w-3xl"><Story /></div>],
})

/** Every stage once; the number links to the order page; days in the shop's time zone. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Order #1044" })).toHaveAttribute("href", "/order/order_1044")
    await expect(canvas.getByText("Placed 10 Dec 2026")).toBeVisible()
  },
})

export const Loading = meta.story({
  args: { view: { kind: "loading" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent("Loading your orders")
  },
})

export const Empty = meta.story({
  args: { view: { kind: "ready", orders: [] } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Start shopping" })).toBeVisible()
  },
})

export const Failed = meta.story({
  args: { view: { kind: "error" } },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("We could not load your orders.")
    await userEvent.click(canvas.getByRole("button", { name: "Try again" }))
    await expect(args.onRetry).toHaveBeenCalledTimes(1)
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
export const PhoneLoading = meta.story({ args: { view: { kind: "loading" } }, globals: { viewport: { value: "mobile2", isRotated: false } } })
