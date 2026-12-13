import type { StoreVariant } from "./types"

type Stock = Pick<StoreVariant, "manage_inventory" | "allow_backorder" | "inventory_quantity">

/** The most of one item the server takes in one line of a bag. */
const MAX_PER_LINE = 100

/** The server counts stock as on_hand - reserved and refuses an order that would go below zero; this only shows it truthfully. */
export function isSoldOut(variant: Stock): boolean {
  return variant.manage_inventory && !variant.allow_backorder && (variant.inventory_quantity ?? 0) <= 0
}

export function maxQuantity(variant: Stock): number {
  if (isSoldOut(variant)) return 0
  if (!variant.manage_inventory || variant.allow_backorder) return MAX_PER_LINE
  return Math.min(variant.inventory_quantity ?? 0, MAX_PER_LINE)
}
