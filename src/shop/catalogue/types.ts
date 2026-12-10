// The parts of the store API's product that the storefront reads (server/openapi/store-phase1.yaml: Product, Variant).
export type StoreVariant = {
  id: string
  title: string
  sku?: string | null
  manage_inventory: boolean
  allow_backorder: boolean
  /** on_hand - reserved; present only when manage_inventory is true. */
  inventory_quantity?: number
  /** Decimals in whole units (12.5), not minor units. */
  calculated_price: {
    calculated_amount: number
    original_amount: number
    currency_code: string
    calculated_price: { price_list_type: string | null }
  }
}

export type StoreProduct = {
  id: string
  handle: string
  title: string
  subtitle?: string | null
  description?: string | null
  categories?: Array<{ id: string; name: string; handle: string }>
  thumbnail: string | null
  images: Array<{ id: string; url: string }>
  variants: StoreVariant[]
  /** The owner's page details (`kc_*` keys). */
  metadata?: Record<string, unknown>
}

/** A category as the store API lists it (`/store/product-categories`). Children come as short references. */
export type StoreCategoryRef = { id: string; name: string; handle: string; rank: number }
export type StoreCategory = StoreCategoryRef & {
  parent_category_id: string | null
  category_children?: StoreCategoryRef[]
  /** The owner's pictures as full addresses, each only when set: `kc_image` (square tile), `kc_hero_image` (wide home banner). */
  metadata?: Record<string, unknown>
}
