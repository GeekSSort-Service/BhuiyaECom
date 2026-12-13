import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { detail } from "@/shop/testing/fixtures"
import { StickyBuyBar } from "./StickyBuyBar"

// The bar draws itself only after the buy box has scrolled up out of the window: this page has a "buy box" and a long page under
// it, and each story scrolls past it. Phones only (the bar is hidden from 48rem), so each story is on the phone viewport.
const meta = preview.meta({
  component: StickyBuyBar,
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
  globals: { viewport: { value: "mobile2", isRotated: false } },
  args: { product: detail({ title: "Basmati rice sample", currencyCode: "pgk", variants: [{ id: "variant_1", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 9 }] }) },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <div id="product-buy" className="p-4">The buy box</div>
        <div className="h-[200vh] p-4">The rest of a long page</div>
        <Story />
      </BagProviders>
    ),
  ],
})

const scrollPast = async () => {
  window.scrollTo(0, 1200)
  await new Promise((done) => setTimeout(done, 300))
}

/** Scrolled past the buy box: the name, the price and Add to bag stay at the bottom. */
export const Single = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("region", { name: "Buy Basmati rice sample" })).not.toBeInTheDocument()
    await scrollPast()
    await expect(await canvas.findByRole("region", { name: "Buy Basmati rice sample" })).toBeVisible()
    await expect(canvas.getByRole("button", { name: "Add to bag: Basmati rice sample" })).toBeVisible()
  },
})
/** With a choice of options: "From" the lowest price, and a link up to choose (the bar does not guess an option). */
export const WithOptions = meta.story({
  args: {
    product: detail({
      title: "Basmati rice sample", currencyCode: "pgk", hasChoice: true,
      variants: [
        { id: "variant_1", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 9 },
        { id: "variant_2", title: "1 kg", priceMinor: 650, wasMinor: null, soldOut: false, maxQuantity: 9 },
      ],
    }),
  },
  play: async ({ canvas }) => {
    await scrollPast()
    await expect(await canvas.findByText("From K6.50")).toBeVisible()
    await expect(canvas.getByRole("link", { name: "Choose options: Basmati rice sample" })).toHaveAttribute("href", "#product-buy")
  },
})
/** Nothing can be bought: the button says so and cannot be pressed. */
export const SoldOut = meta.story({
  args: { product: detail({ title: "Basmati rice sample", currencyCode: "pgk", soldOut: true, variants: [{ id: "variant_1", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: true, maxQuantity: 0 }] }) },
  play: async ({ canvas }) => {
    await scrollPast()
    await expect(await canvas.findByRole("button", { name: "Sold out: Basmati rice sample" })).toBeDisabled()
  },
})
