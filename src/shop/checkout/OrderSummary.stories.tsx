import preview from "../../../.storybook/preview"
import { checkoutSummary } from "@/shop/testing/checkout"
import { OrderSummary } from "./OrderSummary"

const meta = preview.meta({
  title: "Checkout/OrderSummary",
  component: OrderSummary,
  args: { summary: checkoutSummary() },
  decorators: [(Story) => <div className="w-full max-w-sm"><Story /></div>],
})

/** Phone: closed, the count and total in its line. From 64rem: the open panel. */
export const Default = meta.story()

export const DeliveryNotChosen = meta.story({ args: { summary: checkoutSummary("pgk", { deliveryMinor: null, totalMinor: 3400 }) } })

export const WithDiscount = meta.story({ args: { summary: checkoutSummary("pgk", { discountMinor: 500, promoCode: "SAMPLE5", totalMinor: 3650 }) } })

/** On a phone the panel is a closed disclosure with the count and total in its line. */
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })

/** Folded (the checkout popup): a closed disclosure at every width. */
export const Folded = meta.story({ tags: ["ai-generated"], args: { folded: true } })
