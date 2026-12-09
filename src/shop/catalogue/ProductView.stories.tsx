import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { detail, sampleImage } from "@/shop/testing/fixtures"
import type { DetailVariant } from "./detail"
import { ProductView } from "./ProductView"

const variants: DetailVariant[] = [
  { id: "variant_31", title: "1 kg", priceMinor: 650, wasMinor: 790, soldOut: false, maxQuantity: 40 },
  { id: "variant_32", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 3 },
  { id: "variant_33", title: "10 kg", priceMinor: 5400, wasMinor: null, soldOut: true, maxQuantity: 0 },
]
const images = [
  { id: "g1", url: sampleImage("Front", "#E8D2A6", 800) },
  { id: "g2", url: sampleImage("Back", "#FFBE3D", 800) },
  { id: "g3", url: sampleImage("Label", "#9CC8F0", 800) },
]
const rice = detail({
  title: "Rice sample", handle: "rice-sample", subtitle: "Long grain, packed in Lae", currencyCode: "pgk", hasChoice: true, images, variants,
  description: "Long grain white rice, cleaned and packed in Lae.\nCooks in 12 minutes.",
  categories: [{ id: "pcat_pantry", name: "Pantry", handle: "pantry" }, { id: "pcat_rice", name: "Rice", handle: "rice" }],
})

// The page's buy box adds to the bag, so the page is rendered inside the shop's bag providers.
const meta = preview.meta({
  title: "Catalogue/ProductView",
  component: ProductView,
  args: { product: rice },
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <div className="mx-auto max-w-5xl p-4">
          <Story />
        </div>
      </BagProviders>
    ),
  ],
})

/** Trail, pictures, name (the page's h1), subtitle, buy box with options, the words. */
export const WithOptions = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 1, name: "Rice sample" })).toBeInTheDocument()
    await expect(canvas.getByRole("radio", { name: /1 kg/ })).toBeChecked()
    await expect(canvas.getByRole("link", { name: "Pantry" })).toHaveAttribute("href", "/category/pantry")
  },
})
export const SingleOptionNoPicture = meta.story({
  args: {
    product: detail({
      title: "Tea sample", handle: "tea-sample", currencyCode: "pgk", images: [], description: null,
      variants: [{ id: "variant_41", title: "one", priceMinor: 1250, wasMinor: null, soldOut: false, maxQuantity: 60 }],
    }),
  },
})
export const SoldOut = meta.story({
  args: {
    product: detail({
      title: "Bread sample", handle: "bread-sample", soldOut: true, currencyCode: "pgk", images: images.slice(0, 1),
      variants: [{ id: "variant_42", title: "one", priceMinor: 450, wasMinor: null, soldOut: true, maxQuantity: 0 }],
    }),
  },
})
