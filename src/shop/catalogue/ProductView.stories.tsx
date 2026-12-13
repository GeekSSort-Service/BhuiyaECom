import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { cards, detail, richDetails, sampleImage } from "@/shop/testing/fixtures"
import { readPageDetails } from "./pageDetails"
import { reviewPage } from "@/shop/testing/review-fixtures"
import type { DetailVariant } from "./detail"
import { ProductView } from "./ProductView"

const variants: DetailVariant[] = [
  { id: "variant_31", title: "1 kg", priceMinor: 650, wasMinor: 790, soldOut: false, maxQuantity: 40 },
  { id: "variant_32", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 3 },
  { id: "variant_33", title: "10 kg", priceMinor: 5400, wasMinor: null, soldOut: true, maxQuantity: 0 },
]
const images = [
  { id: "g1", url: sampleImage("Front", "#E8D2A6", 800) },
  { id: "g2", url: sampleImage("Back", "#FFD97A", 800) },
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
    // the trail and the category above the name both lead to the category
    await expect(canvas.getAllByRole("link", { name: "Pantry" })).toHaveLength(2)
    await expect(canvas.getByRole("list", { name: "Why shop with us" })).toBeVisible()
  },
})
/** The whole page: buy card with savings and promises, the words and facts, and more from the category. */
export const WithMoreFromTheCategory = meta.story({
  args: { related: cards(8) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "More from Pantry" })).toBeVisible()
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

/** The whole page: ribbon on the picture, buy box, then About, Product details and Questions with the jump list. */
export const WithFullPageDetails = meta.story({
  args: { product: { ...rice, sku: "RC-5", about: readPageDetails(richDetails) }, related: cards(3) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation", { name: "On this page" })).toBeVisible()
    await expect(canvas.getByRole("heading", { level: 2, name: "Questions and answers" })).toBeVisible()
  },
})

/** Everything: the stars under the name, "Frequently bought together", the details, and the customer reviews. */
export const WithReviewsAndBundle = meta.story({
  args: {
    product: { ...rice, sku: "RC-5", about: readPageDetails(richDetails) },
    related: cards(3),
    reviews: reviewPage(),
    reviewActions: { write: async () => ({ ok: true as const, published: false }), vote: async () => ({ ok: true as const, helpful: 4 }) },
    bundles: [
      {
        id: "bnd_1", title: "Weekend rice and oil pack", badge: "Save 15%", originalMinor: 5390, totalMinor: 4581, savingMinor: 809, savingPercent: 15, available: true,
        parts: [
          { productId: "prod_1", variantId: "variant_32", quantity: 1, title: "Rice sample", variantTitle: "5 kg", handle: "rice-sample", imageUrl: null, unitMinor: 2900, bundleUnitMinor: 2465, inStock: true },
          { productId: "prod_2", variantId: "variant_90", quantity: 1, title: "Cooking oil 2L", variantTitle: "", handle: "oil", imageUrl: null, unitMinor: 2490, bundleUnitMinor: 2116, inStock: true },
        ],
      },
    ],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /4.3 out of 5 from 12 reviews/ })).toBeVisible()
    await expect(canvas.getByRole("heading", { level: 2, name: "Frequently bought together" })).toBeVisible()
    await expect(canvas.getByRole("heading", { level: 2, name: "Customer reviews" })).toBeVisible()
  },
})
