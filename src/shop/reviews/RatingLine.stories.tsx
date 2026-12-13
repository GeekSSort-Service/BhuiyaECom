import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { reviewPage } from "@/shop/testing/review-fixtures"
import { RatingLine } from "./RatingLine"

const meta = preview.meta({ component: RatingLine, tags: ["ai-generated"], args: { summary: reviewPage().summary } })

/** Under the product's name: the stars and the count, a link down to the reviews. */
export const Default = meta.story({ play: async ({ canvas }) => { await expect(canvas.getByRole("link", { name: /4.3 out of 5 from 12 reviews/ })).toBeVisible() } })
/** Nobody has reviewed it: nothing is drawn. */
export const NoReviews = meta.story({
  args: { summary: { average: 0, count: 0, photos: 0, histogram: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } } },
  play: async ({ canvasElement }) => { await expect(canvasElement.querySelector("a")).toBeNull() },
})
