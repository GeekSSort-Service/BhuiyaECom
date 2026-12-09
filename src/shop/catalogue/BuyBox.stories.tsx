import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { detail } from "@/shop/testing/fixtures"
import { BuyBox } from "./BuyBox"
import type { DetailVariant } from "./detail"

const variants: DetailVariant[] = [
  { id: "variant_31", title: "1 kg", priceMinor: 650, wasMinor: 790, soldOut: false, maxQuantity: 40 },
  { id: "variant_32", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 3 },
  { id: "variant_33", title: "10 kg", priceMinor: 5400, wasMinor: null, soldOut: true, maxQuantity: 0 },
]

// Add to bag is the bag's: the box is always rendered inside the shop's bag providers (here with a bag held in memory).
const meta = preview.meta({
  title: "Catalogue/BuyBox",
  component: BuyBox,
  args: { product: detail({ title: "Rice sample", hasChoice: true, currencyCode: "pgk", variants }) },
  decorators: [
    (Story) => (
      <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
        <div className="max-w-[30rem] rounded-xl border border-line bg-card p-5 shadow-card">
          <Story />
        </div>
      </BagProviders>
    ),
  ],
})

/** Starts on the first option that can be bought, with its price, the old price and stock. */
export const WithOptions = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("radio", { name: /1 kg/ })).toBeChecked()
    await expect(canvas.getByText("In stock")).toBeInTheDocument()
  },
})
/** Picking 5 kg changes the price and the stock words ("Only 3 left"), then adds that option. */
export const PickAnotherOption = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("radio", { name: /5 kg/ }))
    await expect(canvas.getByText("Only 3 left")).toBeInTheDocument()
    await userEvent.click(canvas.getByRole("button", { name: "Add to bag: Rice sample" }))
    await expect(await canvas.findByRole("textbox", { name: "Quantity of Rice sample" })).toHaveValue("1")
  },
})
/** One option: no picker. */
export const SingleOption = meta.story({
  args: {
    product: detail({ title: "Tea sample", currencyCode: "pgk", variants: [{ id: "variant_41", title: "one", priceMinor: 1250, wasMinor: null, soldOut: false, maxQuantity: 60 }] }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("radio")).not.toBeInTheDocument()
    await expect(canvas.getByRole("button", { name: "Add to bag: Tea sample" })).toBeEnabled()
  },
})
export const SoldOut = meta.story({
  args: {
    product: detail({ title: "Bread sample", soldOut: true, currencyCode: "pgk", variants: [{ id: "variant_42", title: "one", priceMinor: 450, wasMinor: null, soldOut: true, maxQuantity: 0 }] }),
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: /sold out/i })).toBeDisabled()
  },
})
