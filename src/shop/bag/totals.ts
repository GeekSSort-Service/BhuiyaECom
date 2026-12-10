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

/**
 * The bag's summary. Only adds up what the server already priced (RULES 3.2), plus the delivery fee checkout will charge for the
 * chosen area (area.ts) once it is known; delivery is not taxed, so the server's total then grows by exactly that fee.
 */
export function bagTotals(bag: Bag, deliveryMinor: number | null = null): TotalsView {
  const savedMinor = bag.lines.reduce((sum, line) => sum + (line.wasUnitMinor === null ? 0 : (line.wasUnitMinor - line.unitMinor) * line.quantity), 0)
  return {
    itemsMinor: bag.itemsMinor,
    discountMinor: bag.discountMinor,
    deliveryMinor,
    totalMinor: bag.totalMinor + (deliveryMinor ?? 0),
    savedMinor,
    currencyCode: bag.currencyCode,
    promoCode: bag.promoCode,
    count: bag.count,
  }
}
