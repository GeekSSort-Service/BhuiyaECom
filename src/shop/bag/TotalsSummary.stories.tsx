import preview from "../../../.storybook/preview"
import { Totals } from "./TotalsSummary"

const meta = preview.meta({
  title: "Bag/Totals",
  component: Totals,
  decorators: [
    (Story) => (
      <div className="w-72 rounded-lg border border-line bg-card p-3">
        <Story />
      </div>
    ),
  ],
})

/** Delivery not known yet: "Total so far". */
export const DeliveryLater = meta.story({
  args: { totals: { itemsMinor: 7330, discountMinor: 0, deliveryMinor: null, totalMinor: 7330, currencyCode: "pgk", count: 6 } },
})
export const PromoAndSavings = meta.story({
  args: { totals: { itemsMinor: 7330, discountMinor: 733, deliveryMinor: null, totalMinor: 6597, savedMinor: 900, promoCode: "SAVE10", currencyCode: "pgk", count: 6 } },
})
export const DeliveryKnown = meta.story({
  args: { totals: { itemsMinor: 7330, discountMinor: 0, deliveryMinor: 1500, totalMinor: 8830, currencyCode: "pgk", count: 6 } },
})
export const FreeDelivery = meta.story({
  args: { totals: { itemsMinor: 7330, discountMinor: 0, deliveryMinor: 0, totalMinor: 7330, currencyCode: "pgk", count: 6 } },
})
