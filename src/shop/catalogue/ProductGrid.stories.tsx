import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { card, sampleImage } from "@/shop/testing/fixtures"
import { ProductGrid } from "./ProductGrid"

const pictured = (n: number, label: string, color: string, over = {}) => card(n, { imageUrl: sampleImage(label, color), title: `${label} sample`, ...over })

// The cards' add buttons are the bag's: a grid is always rendered inside the shop's bag providers.
const meta = preview.meta({
  title: "Catalogue/ProductGrid",
  component: ProductGrid,
  args: { label: "Product card states" },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <Story />
      </BagProviders>
    ),
  ],
})

/** Normal, on sale, from-price, sold out, no picture, a long name. */
export const AllStates = meta.story({
  args: {
    products: [
      pictured(1, "Rice", "#E8D2A6"),
      pictured(2, "Banana", "#FFD23F", { wasMinor: 1500, priceMinor: 1000 }),
      pictured(3, "Milk", "#9CC8F0", { fromPrice: true }),
      pictured(4, "Bread", "#C99A5B", { soldOut: true, variantId: null }),
      card(5, { title: "A product with no picture yet" }),
      pictured(6, "Tea", "#2E7D4F", { title: "A very long product name that has to wrap onto two or three lines in the card" }),
    ],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Product card states" })).toBeInTheDocument()
    await expect(canvas.getAllByRole("listitem")).toHaveLength(6)
  },
})
export const OneProduct = meta.story({ args: { products: [pictured(1, "Rice", "#E8D2A6")] } })
export const Empty = meta.story({
  args: { products: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("list")).not.toBeInTheDocument()
  },
})
export const EmptyWithOwnText = meta.story({ args: { products: [], emptyText: "Nothing matches your search." } })
