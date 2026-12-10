import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PlaceOrderBar } from "./PlaceOrderBar"

const meta = preview.meta({
  title: "Checkout/PlaceOrderBar",
  component: PlaceOrderBar,
  tags: ["ai-generated"],
  args: { total: "K52.00" },
  // in the shop it is the last child of the checkout form; --gutter is the page's side padding
  decorators: [(Story) => <form className="mx-auto w-full max-w-md px-4 [--gutter:1rem]" onSubmit={(e) => e.preventDefault()}><Story /></form>],
})

export const Ready = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Place order · K52.00" })).toBeEnabled()
  },
})

/** Placing: busy, a second press does nothing. */
export const Placing = meta.story({ args: { pending: true } })

/** On a phone it sticks to the bottom edge. */
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })

/** In the checkout popup: stuck to the bottom of the popup, with what the shopper saves above the button. */
export const InPopup = meta.story({
  args: { inDialog: true, saved: "You save K5.00" },
  decorators: [(Story) => <div className="mx-auto h-64 w-full max-w-md overflow-y-auto bg-surface px-5 py-4"><div className="h-96" /><Story /></div>],
  play: async ({ canvas }) => {
    await expect(canvas.getByText("You save K5.00")).toBeVisible()
    await expect(canvas.getByRole("button", { name: "Place order · K52.00" })).toBeVisible()
  },
})
