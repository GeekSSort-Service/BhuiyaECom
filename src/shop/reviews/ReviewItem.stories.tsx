import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { review } from "@/shop/testing/review-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import { ReviewItem } from "./ReviewItem"

const meta = preview.meta({
  component: ReviewItem,
  tags: ["ai-generated"],
  args: { review: review(1), timeZone: "Pacific/Port_Moresby", shopName: "Bhuiya" },
  decorators: [(Story) => <div className="max-w-2xl"><Story /></div>],
})

/** Who, when, the stars (said in words to a screen reader), the headline and the words. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("article", { name: "Lovely rice" })).toBeVisible()
    await expect(canvas.getByText("1 Dec 2026")).toBeVisible()
  },
})
/** By someone who bought it here. */
export const Verified = meta.story({ args: { review: review(1, { verified: true }) }, play: async ({ canvas }) => { await expect(canvas.getByText("Bought here")).toBeVisible() } })
/** No headline: the article is named "Review by …". */
export const NoHeadline = meta.story({ args: { review: review(1, { title: null }) }, play: async ({ canvas }) => { await expect(canvas.getByRole("article", { name: "Review by Ana Kila" })).toBeVisible() } })
/** The customer's pictures link to the full size. */
export const WithPhotos = meta.story({
  args: { review: review(1, { images: [sampleImage("Photo 1", "#E8D2A6", 160), sampleImage("Photo 2", "#FFD97A", 160)] }) },
  play: async ({ canvas }) => { await expect(canvas.getAllByRole("link", { name: /Photo \d of 2 from Ana Kila/ })).toHaveLength(2) },
})
/** The shop's own answer, under the review. */
export const WithReply = meta.story({ args: { review: review(1, { reply: "Thank you, Ana! We are glad it cooks well." }) }, play: async ({ canvas }) => { await expect(canvas.getByText("Reply from Bhuiya")).toBeVisible() } })
/** Voting is not possible here: the count is only words. */
export const ReadOnly = meta.story({ play: async ({ canvas }) => { await expect(canvas.getByText("3 found this helpful")).toBeVisible() } })
/** Helpful: one press, thanks, the new count, and the button stays pressed. */
export const Votable = meta.story({
  args: { vote: fn(async () => ({ ok: true as const, helpful: 4 })) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Helpful (3)" }))
    await expect(await canvas.findByText("Thanks for telling us")).toBeVisible()
    await expect(canvas.getByRole("button", { name: "Helpful (4)" })).toBeDisabled()
  },
})
/** The vote did not go through: it says why and can be tried again. */
export const VoteRefused = meta.story({
  args: { vote: fn(async () => ({ ok: false as const, error: "rate_limited" as const, message: "You have sent a lot just now. Try again in a few minutes." })) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Helpful (3)" }))
    await expect(await canvas.findByText(/Try again in a few minutes/)).toBeVisible()
    await expect(canvas.getByRole("button", { name: "Helpful (3)" })).toBeEnabled()
  },
})
