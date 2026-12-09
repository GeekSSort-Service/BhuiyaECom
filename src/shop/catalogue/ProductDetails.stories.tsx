import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { ProductDetails } from "./ProductDetails"

const short = "Long grain white rice, cleaned and packed in Lae.\nCooks in 12 minutes."
const long = Array.from({ length: 8 }, (_, i) => `Paragraph ${i + 1}: long grain white rice, grown, cleaned and packed with care, then checked again before it is sent to the shop.`).join("\n\n")

const meta = preview.meta({
  title: "Catalogue/ProductDetails",
  component: ProductDetails,
  args: { description: short },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
})

/** A short description is shown as it is, the owner's line breaks kept. */
export const Short = meta.story()
/** A long one folds behind a closed "Product details" disclosure. */
export const Long = meta.story({
  args: { description: long },
  play: async ({ canvas, userEvent }) => {
    const summary = canvas.getByText("Product details")
    await expect(canvas.getByText(/^Paragraph 1:/)).not.toBeVisible()
    await userEvent.click(summary)
    await expect(canvas.getByText(/^Paragraph 1:/)).toBeVisible()
  },
})
/** No description: nothing is drawn. */
export const None = meta.story({
  args: { description: null },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText("Product details")).not.toBeInTheDocument()
    await expect(canvas.queryByText(/rice/i)).not.toBeInTheDocument()
  },
})
