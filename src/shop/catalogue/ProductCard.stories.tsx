import preview from "../../../.storybook/preview"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { card } from "@/shop/testing/fixtures"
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
