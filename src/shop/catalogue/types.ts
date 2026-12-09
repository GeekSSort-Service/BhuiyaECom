// The parts of the store API's product that the storefront reads (server/openapi/store-phase1.yaml: Product, Variant).
export type StoreVariant = {
  id: string
  title: string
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
  thumbnail: string | null
  images: Array<{ id: string; url: string }>
  variants: StoreVariant[]
}
