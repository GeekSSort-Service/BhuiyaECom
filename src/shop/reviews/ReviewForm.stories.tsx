import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { pngPhoneRules } from "@/shop/checkout/phone"
import { ReviewForm } from "./ReviewForm"

const meta = preview.meta({
  component: ReviewForm,
  tags: ["ai-generated"],
  args: { productId: "prod_1", rules: pngPhoneRules, submit: fn(async () => ({ ok: true as const, published: false })) },
  decorators: [(Story) => <div className="max-w-xl"><Story /></div>],
})

/** One button: most visitors only read. */
export const Closed = meta.story({ play: async ({ canvas }) => { await expect(canvas.getByRole("button", { name: "Write a review" })).toBeVisible() } })

const open = async ({ canvas, userEvent }: { canvas: { getByRole: (r: string, o: { name: string }) => HTMLElement }; userEvent: { click: (e: Element) => Promise<void> } }) => {
  await userEvent.click(canvas.getByRole("button", { name: "Write a review" }))
}

/** Stars, name, mobile number, an optional headline and the words. */
export const Opened = meta.story({ play: async (context) => { await open(context); await expect(context.canvas.getByRole("form", { name: "Your review" })).toBeVisible() } })
/** The server says which fields are wrong: each says why beside it, and what was typed stays. */
export const WrongFields = meta.story({
  args: { submit: fn(async () => ({ ok: false as const, error: "invalid" as const, message: "Check the details and try again.", fields: { rating: "Choose 1 to 5 stars", body: "Write at least a sentence (10 to 2000 letters)" } })) },
  play: async (context) => {
    await open(context)
    await context.userEvent.click(context.canvas.getByRole("button", { name: "Send review" }))
    await expect(await context.canvas.findByText(/write at least a sentence/i)).toBeVisible()
  },
})
/** A refusal that is not about one field comes in a box, and the form stays open. */
export const Refused = meta.story({
  args: { submit: fn(async () => ({ ok: false as const, error: "invalid" as const, message: "You've already reviewed this product" })) },
  play: async (context) => {
    await open(context)
    await context.userEvent.click(context.canvas.getByRole("button", { name: "Send review" }))
    await expect(await context.canvas.findByText("You've already reviewed this product")).toBeVisible()
  },
})
/** Sent: the owner reads it first, so the thanks says so. */
export const Sent = meta.story({
  play: async (context) => {
    await open(context)
    await context.userEvent.click(context.canvas.getByRole("button", { name: "Send review" }))
    await expect(await context.canvas.findByText(/the shop reads every review/i)).toBeVisible()
  },
})
