import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { reviewPage } from "@/shop/testing/review-fixtures"
import { ReviewSummaryView } from "./ReviewSummaryView"

const meta = preview.meta({
  component: ReviewSummaryView,
  tags: ["ai-generated"],
  args: { summary: reviewPage().summary },
  decorators: [(Story) => <div className="max-w-2xl"><Story /></div>],
})

/** The average large, the stars, and a row of words for each star (the bars only draw the same numbers). */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("4.3")).toBeVisible()
    await expect(canvas.getByRole("list", { name: "Reviews by stars" })).toBeVisible()
  },
})
/** One review: "Based on 1 review", "1 review (100%)". */
export const OneReview = meta.story({
  args: { summary: { average: 4, count: 1, photos: 0, histogram: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 0 } } },
  play: async ({ canvas }) => { await expect(canvas.getByText("Based on 1 review")).toBeVisible() },
})
