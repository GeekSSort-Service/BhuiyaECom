import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { detail, richDetails } from "@/shop/testing/fixtures"
import { readPageDetails } from "./pageDetails"
import { ProductDetails } from "./ProductDetails"

const words = "Long grain white rice, cleaned and packed in Lae.\nCooks in 12 minutes."
const rice = detail({
  title: "Rice", description: words, hasChoice: true,
  categories: [{ id: "pcat_rice", name: "Rice & grains", handle: "rice-and-grains" }],
  variants: [
    { id: "variant_1", title: "1 kg", priceMinor: 650, wasMinor: null, soldOut: false, maxQuantity: 40 },
    { id: "variant_2", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 30 },
  ],
})

const meta = preview.meta({
  title: "Catalogue/ProductDetails",
  component: ProductDetails,
  args: { product: rice },
  decorators: [
    (Story) => (
      <div className="max-w-3xl">
        <Story />
      </div>
    ),
  ],
})

/** The owner's words (line breaks kept) and the facts we know: category and, with a choice, the options. */
export const WithWordsAndFacts = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "About this product" })).toBeVisible()
    await expect(canvas.getByText("1 kg, 5 kg")).toBeVisible()
  },
})
/** No description yet: only the facts. */
export const FactsOnly = meta.story({
  args: { product: detail({ ...rice, description: null }) },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText("About this product")).not.toBeInTheDocument()
    await expect(canvas.getByText("Category")).toBeVisible()
  },
})
/** Nothing to say: nothing is drawn. */
export const None = meta.story({
  args: { product: detail({ description: null, categories: [] }) },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("h2")).toBeNull()
  },
})

/** Everything the owner can fill in: highlights, who, how to use, ingredients, the facts, a warning box, questions, and the jump list. */
export const FullPageDetails = meta.story({
  args: { product: detail({ ...rice, sku: "RC-5", about: readPageDetails(richDetails) }) },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("navigation", { name: "On this page" })).toBeVisible()
    await expect(canvas.getByText("Vitamin B1")).toBeVisible()
    await expect(canvas.getByRole("note")).toHaveTextContent("Keep in a cool, dry place")
    await expect(canvas.getByText("Up to 12 months, kept dry and cool.")).not.toBeVisible()
    await userEvent.click(canvas.getByText("How long does a bag keep?"))
    await expect(canvas.getByText("Up to 12 months, kept dry and cool.")).toBeVisible()
  },
})
