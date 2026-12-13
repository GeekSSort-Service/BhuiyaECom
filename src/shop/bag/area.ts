// Where the bag goes, asked once in the bag panel and remembered on this browser (docs/checkout-flow.md): Port Moresby or the
// rest of Papua New Guinea. The fee shown for it is the one checkout charges: the owner's charges (GET /store/kc/delivery) and
// the server's own rule, free once the items after the discount reach the threshold (server/src/domain/totals.rs delivery_fee).
// Pure: no cookies here (DeliveryArea.tsx keeps the choice).
import type { DeliveryFees } from "@/shop/info/delivery"
import type { Bag } from "./types"

export type DeliveryArea = "pom" | "png"

/** The cookie that remembers the area (not personal data: two values, no address). */
export const AREA_COOKIE = "bx_area"

export function parseArea(value: string | undefined | null): DeliveryArea | null {
  return value === "pom" || value === "png" ? value : null
}

export type AreaDelivery = {
  /** In toea; null = not known yet (no area, or the shop's charges could not be read). */
  deliveryMinor: number | null
  /** How much more (in toea) makes delivery free; 0 = free now; null = the owner set no threshold. */
  freeLeftMinor: number | null
  freeOverMinor: number
}

export function areaDelivery(bag: Bag, fees: DeliveryFees | null, area: DeliveryArea | null): AreaDelivery {
  if (!fees) return { deliveryMinor: null, freeLeftMinor: null, freeOverMinor: 0 }
  const counted = bag.itemsMinor - bag.discountMinor
  const free = fees.freeOverMinor > 0 && counted >= fees.freeOverMinor
  const freeLeftMinor = fees.freeOverMinor > 0 ? Math.max(fees.freeOverMinor - counted, 0) : null
  const fee = area === "pom" ? fees.insideMinor : area === "png" ? fees.outsideMinor : null
  return { deliveryMinor: fee === null ? null : free ? 0 : fee, freeLeftMinor, freeOverMinor: fees.freeOverMinor }
}

export type BagStep = "empty" | "sold-out" | "area" | "checkout"

/** A line with none left cannot be bought: it has to go before the bag can move on. */
export const soldOutLines = (bag: Bag) => bag.lines.filter((line) => line.maxQuantity === 0)

export function bagStep(bag: Bag, area: DeliveryArea | null): BagStep {
  if (bag.lines.length === 0) return "empty"
  if (soldOutLines(bag).length > 0) return "sold-out"
  return area ? "checkout" : "area"
}
