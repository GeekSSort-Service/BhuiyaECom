import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { RatingStars } from "./Rating"

const meta = preview.meta({
  title: "UI/Rating",
  component: RatingStars,
  args: { value: 4.5, count: 12 },
})

/** Halves, said as one sentence. */
export const HalfStars = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("4.5 out of 5 from 12 reviews")).toBeInTheDocument()
  },
})
export const SmallOneReview = meta.story({
  name: "Small, one review",
  args: { value: 3, count: 1, size: "sm" },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("3 out of 5 from 1 review")).toBeInTheDocument()
  },
})
export const NoCount = meta.story({ args: { value: 5, count: undefined } })
export const ManyReviews = meta.story({ args: { value: 2.5, count: 240 } })
export const NoReviews = meta.story({
  args: { value: 0, count: 0 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("No reviews yet")).toBeVisible()
  },
})
