import { toMinor } from "@/shop/money/money"
import { readPageDetails, type PageDetailData } from "./pageDetails"
import { isSoldOut, maxQuantity } from "./stock"
import type { StoreProduct } from "./types"

export type DetailVariant = { id: string; title: string; priceMinor: number; wasMinor: number | null; soldOut: boolean; maxQuantity: number }

/** What the product page shows. Money is in integer minor units; the currency is the region's. */
export type ProductDetail = {
  id: string
  handle: string
  title: string
  subtitle: string | null
  description: string | null
  images: Array<{ id: string; url: string }>
  categories: Array<{ id: string; name: string; handle: string }>
  currencyCode: string
  /** Nothing can be bought. */
  soldOut: boolean
  /** More than one variant: the shopper has a choice to make, so the variants are named. */
  hasChoice: boolean
  variants: DetailVariant[]
  /** The first option's product code, when the owner gave one. */
  sku: string | null
  /** The owner's page details: benefits, ingredients, how to use, questions. */
  about: PageDetailData
}

export function toDetail(product: StoreProduct): ProductDetail {
  const variants = product.variants.map((v): DetailVariant => {
    const now = toMinor(v.calculated_price.calculated_amount)
    const was = toMinor(v.calculated_price.original_amount)
    return { id: v.id, title: v.title, priceMinor: now, wasMinor: was > now ? was : null, soldOut: isSoldOut(v), maxQuantity: maxQuantity(v) }
  })
  // the thumbnail first, and each picture once
  const urls = new Set<string>()
  const images = [...(product.thumbnail ? [{ id: "thumbnail", url: product.thumbnail }] : []), ...product.images].filter((i) => !urls.has(i.url) && urls.add(i.url))
  return {
    id: product.id,
    handle: product.handle,
    title: product.title,
    subtitle: product.subtitle ?? null,
    description: product.description ?? null,
    images,
    categories: product.categories ?? [],
    currencyCode: product.variants[0]?.calculated_price.currency_code ?? "",
    soldOut: variants.every((v) => v.soldOut),
    hasChoice: variants.length > 1,
    variants,
    sku: product.variants[0]?.sku ?? null,
    about: readPageDetails(product.metadata),
  }
}
