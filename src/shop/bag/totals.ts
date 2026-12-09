import type { Bag } from "./types"

/** What a summary shows (drawer, bag page, checkout, order). Money in integer minor units, every amount from the server. */
export type TotalsView = {
  itemsMinor: number
  discountMinor: number
  /** null = not known yet (the address decides it at checkout); 0 = free. */
  deliveryMinor: number | null
  totalMinor: number
  /** What the shopper saves against the regular prices; shown as "You save" when above 0. */
  savedMinor?: number
  currencyCode: string
  promoCode?: string | null
  /** The pieces in the bag, for "Items (3)". */
  count?: number
}

/** The bag's summary. Only adds up what the server already priced (RULES 3.2: amounts are never worked out here). */
export function bagTotals(bag: Bag): TotalsView {
  const savedMinor = bag.lines.reduce((sum, line) => sum + (line.wasUnitMinor === null ? 0 : (line.wasUnitMinor - line.unitMinor) * line.quantity), 0)
  return {
    itemsMinor: bag.itemsMinor,
    discountMinor: bag.discountMinor,
    deliveryMinor: null,
    totalMinor: bag.totalMinor,
    savedMinor,
    currencyCode: bag.currencyCode,
    promoCode: bag.promoCode,
    count: bag.count,
  }
}
