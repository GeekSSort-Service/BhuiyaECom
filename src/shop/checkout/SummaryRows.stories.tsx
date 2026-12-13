import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { SummaryRows } from "./SummaryRows"

const totals = { currencyCode: "pgk", itemsMinor: 5800, count: 4, discountMinor: 0, deliveryMinor: 0, totalMinor: 5800 }

const meta = preview.meta({
  title: "Checkout/SummaryRows",
  component: SummaryRows,
  args: { totals },
  decorators: [(Story) => <div className="w-full max-w-md rounded-xl border border-line bg-card p-5 shadow-card"><Story /></div>],
})

/** Delivery is free (green words). */
export const FreeDelivery = meta.story()

export const DiscountWithCode = meta.story({
  args: { totals: { ...totals, discountMinor: 500, promoCode: "SAMPLE5", deliveryMinor: 1000, totalMinor: 6300 } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/SAMPLE5/)).toBeVisible()
  },
})

/** Delivery not chosen yet: the total does not claim a price. */
export const DeliveryNotChosen = meta.story({ args: { totals: { ...totals, count: 1, deliveryMinor: null } } })

/** The shopper saves against the regular prices: said under the total. */
export const WithSavings = meta.story({
  args: { totals: { ...totals, deliveryMinor: 750, totalMinor: 6550, savedMinor: 900 } },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("You save K9.00")).toBeVisible()
  },
})
