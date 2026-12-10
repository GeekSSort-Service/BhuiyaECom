import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { card, sampleImage } from "@/shop/testing/fixtures"
import { ProductCard } from "./ProductCard"

// The card's add button is the bag's: a card is always rendered inside the shop's bag providers.
const meta = preview.meta({
  title: "Catalogue/ProductCard",
  component: ProductCard,
  args: { product: card(1) },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <div className="w-60">
          <Story />
        </div>
      </BagProviders>
    ),
  ],
})

export const Default = meta.story()
export const OnSale = meta.story({ args: { product: card(2, { wasMinor: 15000 }) } })
export const FromPrice = meta.story({ args: { product: card(3, { fromPrice: true, variantId: null }) } })
export const SoldOut = meta.story({ args: { product: card(4, { soldOut: true, variantId: null }) } })
export const NoPicture = meta.story({ args: { product: card(5, { imageUrl: null }) } })
export const WithPicture = meta.story({ args: { product: card(6, { imageUrl: sampleImage("Rice", "#E8D2A6"), title: "Rice sample" }), priority: true } })
export const LongName = meta.story({
  args: { product: card(7, { imageUrl: sampleImage("Tea", "#2E7D4F"), title: "A very long product name that has to wrap onto two or three lines in the card" }) },
})
/** Add to bag turns into the quantity stepper. */
export const AddToBag = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /^Add to bag/ }))
    await expect(await canvas.findByRole("textbox", { name: /^Quantity of/ })).toHaveValue("1")
  },
})
