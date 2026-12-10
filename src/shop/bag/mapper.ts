import { maxQuantity } from "@/shop/catalogue/stock"
import { toMinor } from "@/shop/money/money"
import type { Bag, BagLine } from "./types"

// The server's cart, the parts of it the shop reads (server/openapi/store-phase1.yaml: Cart, CartItem). Amounts are decimals in whole units.
type StoreCartItem = {
  id: string
  title: string
  thumbnail: string | null
  quantity: number
  unit_price: number
  compare_at_unit_price: number | null
  total: number
  product_id: string
  product_title: string
  product_handle: string
  variant_id: string
  variant_title: string
  variant: { manage_inventory: boolean; allow_backorder: boolean; inventory_quantity?: number }
  created_at: string
  /** Marks the server puts on a line of a bundle: `kc_bundle_id`, `kc_bundle_title`, `kc_bundle_group`. */
  metadata?: Record<string, unknown>
}
export type StoreCart = {
  id: string
  currency_code: string
  completed_at: string | null
  items: StoreCartItem[]
  item_subtotal: number
  discount_total: number
  total: number
  promotions: Array<{ code: string }>
}

function bundleOf(metadata: Record<string, unknown> | undefined): BagLine["bundle"] {
  const id = metadata?.kc_bundle_id
  const title = metadata?.kc_bundle_title
  return typeof id === "string" && id ? { id, title: typeof title === "string" ? title : "" } : null
}

export const EMPTY_BAG: Bag = { id: null, currencyCode: "", lines: [], count: 0, itemsMinor: 0, discountMinor: 0, totalMinor: 0, promoCode: null, completed: false }

/** The one place the server's cart becomes the shop's bag: money to minor units once, newest line first, a regular price only when higher. */
export function toBag(cart: StoreCart): Bag {
  const lines = [...cart.items]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .map((item): BagLine => {
      const unit = toMinor(item.unit_price)
      const was = item.compare_at_unit_price == null ? null : toMinor(item.compare_at_unit_price)
      return {
        lineId: item.id,
        variantId: item.variant_id,
        productId: item.product_id,
        handle: item.product_handle,
        title: item.product_title,
        variantTitle: item.variant_title,
        imageUrl: item.thumbnail,
        unitMinor: unit,
        wasUnitMinor: was !== null && was > unit ? was : null,
        quantity: item.quantity,
        lineMinor: toMinor(item.total),
        maxQuantity: maxQuantity(item.variant),
        bundle: bundleOf(item.metadata),
      }
    })
  return {
    id: cart.id,
    currencyCode: cart.currency_code,
    lines,
    count: lines.reduce((sum, line) => sum + line.quantity, 0),
    itemsMinor: toMinor(cart.item_subtotal),
    discountMinor: toMinor(cart.discount_total),
    totalMinor: toMinor(cart.total),
    promoCode: cart.promotions[0]?.code ?? null,
    completed: cart.completed_at !== null,
  }
}
