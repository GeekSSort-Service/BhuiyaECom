import { toMinor } from "@/shop/money/money"
import { isSoldOut, maxQuantity } from "./stock"
import type { StoreProduct } from "./types"

/** What a product card shows. Money is in integer minor units; the currency is the region's. */
export type CardData = {
  id: string
  handle: string
  title: string
  imageUrl: string | null
  priceMinor: number
  /** The regular price, only when the server says there is a lower one now. */
  wasMinor: number | null
  currencyCode: string
  /** The variants have different prices: the card shows the lowest, as "From". */
  fromPrice: boolean
  soldOut: boolean
  /** The first variant that can be bought; null when none can. */
  variantId: string | null
  /** More than one variant: the card links to the product page to choose instead of adding. */
  hasChoice?: boolean
  /** The most of `variantId` the shopper may have (stock, at most 100). */
  maxQuantity?: number
}

export function toCard(product: StoreProduct): CardData {
  const { variants } = product
  const buyable = variants.filter((v) => !isSoldOut(v))
  // the cheapest variant is the price shown; the first buyable one is the one added to the bag
  const cheapest = [...variants].sort((a, b) => a.calculated_price.calculated_amount - b.calculated_price.calculated_amount)[0]
  const price = cheapest?.calculated_price
  const priceMinor = price ? toMinor(price.calculated_amount) : 0
  const originalMinor = price ? toMinor(price.original_amount) : 0
  const prices = new Set(variants.map((v) => toMinor(v.calculated_price.calculated_amount)))
  return {
    id: product.id,
    handle: product.handle,
    title: product.title,
    imageUrl: product.thumbnail ?? product.images[0]?.url ?? null,
    priceMinor,
    wasMinor: originalMinor > priceMinor ? originalMinor : null,
    currencyCode: price?.currency_code ?? "",
    fromPrice: prices.size > 1,
    soldOut: buyable.length === 0,
    variantId: buyable[0]?.id ?? null,
    hasChoice: variants.length > 1,
    maxQuantity: buyable[0] ? maxQuantity(buyable[0]) : 0,
  }
}
