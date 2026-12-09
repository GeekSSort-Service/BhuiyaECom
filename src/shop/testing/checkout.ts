// Sample data for the checkout and order components, in tests and the gallery. Currency defaults to PGK (the gallery);
// tests that check amounts pass "usd" so the expected text is plain. Names and places are samples, not customers.
import type { AddressChoices, CheckoutSummary, DeliveryOption, SummaryTotals } from "@/shop/checkout/types"
import type { OrderView, TimelineStep, TrackedOrder } from "@/shop/order/types"
import { sampleImage } from "./fixtures"

export function checkoutSummary(currencyCode = "pgk", over: Partial<SummaryTotals> = {}): CheckoutSummary {
  return {
    lines: [
      { id: "line_1", title: "Rice sample, long grain", variantTitle: "5 kg", imageUrl: sampleImage("Rice", "#E8D2A6", 160), quantity: 2, lineMinor: 2500 },
      { id: "line_2", title: "Milk sample", variantTitle: "1 L", imageUrl: null, quantity: 1, lineMinor: 900 },
    ],
    totals: { currencyCode, itemsMinor: 3400, count: 3, discountMinor: 0, deliveryMinor: 750, totalMinor: 4150, ...over },
  }
}

/** Papua New Guinea's 22 provinces (sample list for the gallery; the page gets the real list from shop settings). */
const provinceNames = [
  "National Capital District", "Central", "Chimbu", "East New Britain", "East Sepik", "Eastern Highlands", "Enga", "Gulf", "Hela",
  "Jiwaka", "Madang", "Manus", "Milne Bay", "Morobe", "New Ireland", "Northern (Oro)", "Autonomous Region of Bougainville",
  "Southern Highlands", "West New Britain", "West Sepik (Sandaun)", "Western", "Western Highlands",
]

export function addressChoices(over: Partial<AddressChoices> = {}): AddressChoices {
  return { countryCode: "pg", provinces: provinceNames.map((name) => ({ value: name, label: name })), ...over }
}

export const deliveryOptions: DeliveryOption[] = [
  { id: "standard", label: "Standard delivery", priceMinor: 0, note: "Sample: next day, we call before we come" },
  { id: "express", label: "Same-day delivery", priceMinor: 1500, note: "Sample: order before 2 pm" },
]

export function orderView(over: Partial<OrderView> = {}): OrderView {
  const summary = checkoutSummary()
  return {
    id: "order_sample", number: "1042", status: "placed", placedAt: "2026-12-09T03:30:00Z", firstName: "Mere",
    lines: summary.lines, totals: summary.totals,
    address: { fullName: "Mere Kila", address1: "Lot 5, Section 12", area: "Boroko", city: "Port Moresby", province: "National Capital District", note: "Blue gate next to the church" },
    deliveryLabel: "Standard delivery", payment: { id: "cod", label: "Cash on delivery" }, phoneMasked: "•••• 0042",
    ...over,
  }
}

const stepLabels = [["placed", "Order placed"], ["confirmed", "Confirmed"], ["shipped", "On the way"], ["delivered", "Delivered"]] as const
const stepTimes = ["2026-12-09T03:30:00Z", "2026-12-09T04:10:00Z", "2026-12-09T06:45:00Z", "2026-12-09T08:05:00Z"]

/** The four steps with the first `done` of them done. */
export function trackSteps(done: number): TimelineStep[] {
  return stepLabels.map(([key, label], i) => ({ key, label, done: i < done, at: i < done ? stepTimes[i]! : null }))
}

export function trackedOrder(over: Partial<TrackedOrder> = {}): TrackedOrder {
  return {
    number: "1042", firstName: "Mere", city: "Port Moresby", totalMinor: 4150, currencyCode: "pgk", cancelled: false, steps: trackSteps(2),
    items: [{ title: "Rice sample, long grain", quantity: 2, imageUrl: sampleImage("Rice", "#E8D2A6", 160) }, { title: "Milk sample", quantity: 1, imageUrl: null }],
    courier: null,
    ...over,
  }
}
