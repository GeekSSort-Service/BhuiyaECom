import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { emptyReviews } from "./review"
import { reviewPage } from "@/shop/testing/review-fixtures"
import { ProductReviews } from "./ProductReviews"

const actions = { write: fn(async () => ({ ok: true as const, published: false })), vote: fn(async () => ({ ok: true as const, helpful: 4 })) }

const meta = preview.meta({
  component: ProductReviews,
  tags: ["ai-generated"],
  parameters: { layout: "padded" },
  args: { page: reviewPage(), productId: "prod_1", timeZone: "Pacific/Port_Moresby", shopName: "Bhuiya", actions },
  decorators: [(Story) => <div className="product-more"><Story /></div>],
})

/** The summary, the form button, the reviews, and how many of all of them are listed. */
export const WithReviews = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Customer reviews" })).toBeVisible()
    await expect(canvas.getAllByRole("article")).toHaveLength(3)
    await expect(canvas.getByText("Showing 3 of 12 reviews")).toBeVisible()
  },
})
/** Nobody has reviewed it yet: an invitation to be first, and the form button. */
export const NoReviews = meta.story({
  args: { page: emptyReviews },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/be the first to say what you think/i)).toBeVisible()
    await expect(canvas.getByRole("button", { name: "Write a review" })).toBeVisible()
  },
})
/** Without the actions the page only reads: no form, no vote buttons. */
export const ReadOnly = meta.story({
  args: { actions: undefined },
  play: async ({ canvas }) => { await expect(canvas.queryByRole("button", { name: "Write a review" })).not.toBeInTheDocument() },
})
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
