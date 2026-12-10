import preview from "../../../.storybook/preview"
import { BagError } from "./BagError"

const meta = preview.meta({
  title: "Bag/BagError",
  component: BagError,
})

export const Refusal = meta.story({ args: { text: "Sorry, an item in your bag is out of stock." } })
export const ShopDown = meta.story({ args: { text: "The shop is having trouble right now. Please try again in a moment." } })
/** No text, nothing drawn. */
export const Nothing = meta.story({ args: { text: undefined } })
