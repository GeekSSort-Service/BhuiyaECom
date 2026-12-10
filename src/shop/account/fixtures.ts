// Sample data for the account tests and stories (made-up people and numbers, not real customers).
import type { OrderSummary, SavedAddress } from "./types"

export function orderSummary(over: Partial<OrderSummary> = {}): OrderSummary {
  return { id: "order_sample", number: "1042", placedAt: "2026-12-09T03:30:00Z", status: "placed", totalMinor: 4150, currencyCode: "pgk", ...over }
}

export const sampleOrders: OrderSummary[] = [
  orderSummary({ id: "order_1044", number: "1044", placedAt: "2026-12-09T22:10:00Z", status: "on_the_way", totalMinor: 12890 }),
  orderSummary({ id: "order_1042", number: "1042", placedAt: "2026-12-02T03:30:00Z", status: "delivered", totalMinor: 4150 }),
  orderSummary({ id: "order_1031", number: "1031", placedAt: "2026-11-20T06:05:00Z", status: "cancelled", totalMinor: 2300 }),
  orderSummary({ id: "order_1029", number: "1029", placedAt: "2026-11-18T01:45:00Z", status: "confirmed", totalMinor: 990 }),
  orderSummary({ id: "order_1020", number: "1020", placedAt: "2026-11-10T09:20:00Z", status: "placed", totalMinor: 56700 }),
]

export function savedAddress(over: Partial<SavedAddress> = {}): SavedAddress {
  return {
    id: "addr_home", isDefault: false, fullName: "Mere Kila", address1: "Lot 5, Section 12", area: "Boroko", city: "Port Moresby",
    province: "National Capital District", note: "Blue gate next to the church",
    ...over,
  }
}

export const sampleAddresses: SavedAddress[] = [
  savedAddress({ isDefault: true }),
  savedAddress({ id: "addr_work", fullName: "Mere Kila", address1: "Unit 3, Waigani Drive", area: "Waigani", note: "" }),
]
