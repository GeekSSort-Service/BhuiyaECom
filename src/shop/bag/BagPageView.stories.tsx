import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import { BagPageView } from "./BagPageView"
import { BagProviders } from "./BagProviders"

const lines = [
  bagLine(1, { title: "Basmati rice sample", variantTitle: "5 kg", imageUrl: sampleImage("Rice", "#E8D2A6", 160), unitMinor: 2450, wasUnitMinor: 2900, quantity: 2, lineMinor: 4900 }),
  bagLine(2, { title: "Milk sample", variantTitle: "1 L", unitMinor: 450, quantity: 1, lineMinor: 450 }),
  bagLine(3, { title: "Cooking oil sample", variantTitle: "2 L", unitMinor: 2111, quantity: 1, lineMinor: 2111, bundle: { id: "bnd_1", title: "Weekend rice and oil pack" } }),
]

// The page reads the shopper's bag, so each story sits in the shop's bag providers with a bag held in memory (like the gallery).
// sample charges: K7.50 in Port Moresby, K15.00 elsewhere, free from K100
const fees = { insideMinor: 750, outsideMinor: 1500, freeOverMinor: 10_000 }
const withBag = (start: ReturnType<typeof bagOf>, area: "pom" | "png" | null = null) => (Story: () => React.JSX.Element) => (
  <BagProviders initial={start} actions={memoryActions(start)} area={area} fees={fees}>
    <div className="mx-auto max-w-6xl p-4">
      <Story />
    </div>
  </BagProviders>
)

const meta = preview.meta({ title: "Bag/BagPageView", component: BagPageView, tags: ["ai-generated"], parameters: { layout: "fullscreen" } })

/** Lines to change, a promo code field, the delivery area, the totals and the same one button as the bag panel. */
export const WithItems = meta.story({
  decorators: [withBag(bagOf(lines))],
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 1, name: "Your bag (4)" })).toBeVisible()
    await expect(canvas.getByRole("button", { name: "Choose delivery area" })).toBeVisible()
  },
})

/** The area is known: delivery is in the total and the button goes to checkout. */
export const AreaChosen = meta.story({
  decorators: [withBag(bagOf(lines), "pom")],
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /^Checkout · / })).toHaveAttribute("href", "/checkout")
  },
})

/** A code the pretend shop accepts (WELCOME takes 10% off): the discount shows and the code can be taken off. */
export const CodeApplied = meta.story({
  decorators: [withBag(bagOf(lines))],
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Promo code" }), "welcome")
    await userEvent.click(canvas.getByRole("button", { name: "Apply" }))
    await expect(await canvas.findByText("Code WELCOME applied")).toBeVisible()
  },
})

/** A code the shop refuses: its words under the field, the bag unchanged. */
export const CodeRefused = meta.story({
  decorators: [withBag(bagOf(lines))],
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Promo code" }), "nope")
    await userEvent.click(canvas.getByRole("button", { name: "Apply" }))
    await expect(await canvas.findByText("The promotion code NOPE is invalid")).toBeVisible()
  },
})

/** Nothing in the bag: a friendly page with a way back to the shop. */
export const Empty = meta.story({
  decorators: [withBag(bagOf([]))],
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Start shopping" })).toBeVisible()
  },
})

export const Phone = meta.story({ decorators: [withBag(bagOf(lines))], globals: { viewport: { value: "mobile2", isRotated: false } } })
