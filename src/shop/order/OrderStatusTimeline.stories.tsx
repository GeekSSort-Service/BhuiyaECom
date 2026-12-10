import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { trackSteps } from "@/shop/testing/checkout"
import { OrderStatusTimeline } from "./OrderStatusTimeline"

// Down on a phone, across in a box 42rem or wider (container query); the box here is the card.
const meta = preview.meta({
  title: "Order/OrderStatusTimeline",
  component: OrderStatusTimeline,
  args: { steps: trackSteps(1), timeZone: "Pacific/Port_Moresby" },
  decorators: [(Story) => <div className="w-full max-w-4xl rounded-xl border border-line bg-card p-5 shadow-card"><Story /></div>],
})

const current = (canvas: { getByRole: (r: "list", o: { name: string }) => HTMLElement }) => canvas.getByRole("list", { name: "Order progress" }).querySelector("[aria-current='step']")

/** Each step: done (tick), now (halo and "Now"), not yet (ring and words). */
export const PlacedOnly = meta.story({
  play: async ({ canvas }) => {
    await expect(current(canvas)).toHaveTextContent("Order placed")
  },
})
export const Confirmed = meta.story({
  args: { steps: trackSteps(2) },
  play: async ({ canvas }) => {
    await expect(current(canvas)).toHaveTextContent("Confirmed")
  },
})
export const OnTheWay = meta.story({
  args: { steps: trackSteps(3) },
  play: async ({ canvas }) => {
    await expect(current(canvas)).toHaveTextContent("On the way")
  },
})
export const Delivered = meta.story({
  args: { steps: trackSteps(4) },
  play: async ({ canvas }) => {
    await expect(current(canvas)).toHaveTextContent("Delivered")
  },
})

/** Cancelled after it was confirmed: the done steps, then a cross and the word. */
export const Cancelled = meta.story({
  args: { steps: trackSteps(2), cancelled: true, cancelledAt: "2026-12-09T05:00:00Z" },
  play: async ({ canvas }) => {
    await expect(current(canvas)).toHaveTextContent("Cancelled")
  },
})

/** A narrow box is always up and down. */
export const NarrowBox = meta.story({
  args: { steps: trackSteps(3) },
  decorators: [(Story) => <div className="w-80 max-w-full"><Story /></div>],
})

export const Phone = meta.story({ args: { steps: trackSteps(3) }, globals: { viewport: { value: "mobile2", isRotated: false } } })
