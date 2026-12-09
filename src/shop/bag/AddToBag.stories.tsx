import { expect, fn, userEvent } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AddToBag } from "./AddToBag"

// The look of each state, from props only; AddToBagButton (own stories) wires it to the bag.
const meta = preview.meta({
  title: "Bag/AddToBag",
  component: AddToBag,
  args: { state: "add", title: "Rice", onAdd: fn(), onQuantity: fn() },
  decorators: [
    (Story) => (
      <div className="w-60">
        <Story />
      </div>
    ),
  ],
})

export const Ready = meta.story({
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Add to bag: Rice" }))
    await expect(args.onAdd).toHaveBeenCalledOnce()
  },
})
export const Adding = meta.story({ args: { state: "adding" } })
export const InBag = meta.story({
  args: { state: "in-bag", quantity: 2, max: 40 },
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "One more Rice" }))
    await expect(args.onQuantity).toHaveBeenCalledWith(3)
  },
})
/** At the most allowed: the plus stays focusable but does nothing. */
export const AtTheLimit = meta.story({
  args: { state: "in-bag", title: "Bananas", quantity: 4, max: 4 },
  play: async ({ canvas, args }) => {
    const more = canvas.getByRole("button", { name: "One more Bananas" })
    await expect(more).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(more)
    await expect(args.onQuantity).not.toHaveBeenCalled()
  },
})
export const Saving = meta.story({ args: { state: "in-bag", title: "Tea", quantity: 3, saving: true } })
export const SoldOut = meta.story({
  args: { state: "sold-out", title: "Bread" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /sold out/i })).toBeDisabled()
  },
})
export const SeveralOptions = meta.story({ args: { state: "choose", title: "Milk", href: "/product/milk" } })
export const Refused = meta.story({ args: { title: "Eggs", error: "Sorry, an item in your bag is out of stock." } })
/** The product page's buy box: the larger control. */
export const Large = meta.story({ args: { size: "lg" } })
