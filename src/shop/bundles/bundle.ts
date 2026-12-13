// A bundle ("Frequently bought together") as the store API sends it (`GET /store/bundles`), in the shop's own shape. Pure; the
// fetch is in bundles.ts (server only). Every amount the server sends is a decimal in whole units: it becomes minor units here, once.
import { toMinor } from "@/shop/money/money"

export type StoreBundle = {
  id: string
  title: string
  handle: string
  description: string | null
  image: string | null
  badge: string | null
  theme: string
  discount_type: string
  discount_value: number
  lines: Array<{
    product_id: string
    variant_id: string
    quantity: number
    title: string
    variant_title: string
    handle: string
    thumbnail: string | null
    unit_price: number
    bundle_unit_price: number
    in_stock: boolean
  }>
  original_total: number
  bundle_total: number
  saving: number
  saving_percent: number
  available: boolean
}

export type BundlePart = {
  productId: string
  variantId: string
  quantity: number
  title: string
  /** The option's name; empty when it says nothing ("Default"). */
  variantTitle: string
  handle: string
  imageUrl: string | null
  /** One piece at its regular price. */
  unitMinor: number
  /** One piece inside the bundle. */
  bundleUnitMinor: number
  inStock: boolean
}

export type Bundle = {
  id: string
  title: string
  badge: string | null
  parts: BundlePart[]
  originalMinor: number
  totalMinor: number
  savingMinor: number
  savingPercent: number
  /** Every part can be had now. */
  available: boolean
}

const PLAIN_OPTION = /^(default( variant)?|one)$/i

export function toBundle(raw: StoreBundle): Bundle {
  return {
    id: raw.id,
    title: raw.title,
    badge: raw.badge,
    parts: raw.lines.map((line) => ({
      productId: line.product_id,
      variantId: line.variant_id,
      quantity: line.quantity,
      title: line.title,
      variantTitle: PLAIN_OPTION.test(line.variant_title) ? "" : line.variant_title,
      handle: line.handle,
      imageUrl: line.thumbnail,
      unitMinor: toMinor(line.unit_price),
      bundleUnitMinor: toMinor(line.bundle_unit_price),
      inStock: line.in_stock,
    })),
    originalMinor: toMinor(raw.original_total),
    totalMinor: toMinor(raw.bundle_total),
    savingMinor: toMinor(raw.saving),
    savingPercent: raw.saving_percent,
    available: raw.available,
  }
}
