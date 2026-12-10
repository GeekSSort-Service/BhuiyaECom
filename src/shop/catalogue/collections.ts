import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import { toCard } from "./card"
import type { ProductPage } from "./products"
import type { StoreProduct } from "./types"

// Collections and brands. The store API has one list for both, `GET /store/collections`, in the owner's order; a collection the
// owner wants in the shop's offer row carries `metadata.in_menu: true`.
// findBrand is its own name so the brand page can move to a brands list then without touching the page.

export type Collection = { id: string; title: string; handle: string; description: string | null }
type StoreCollection = { id: string; title: string; handle: string; description?: string | null; metadata?: { in_menu?: unknown } | null }

async function byHandle(handle: string, call: StoreCall): Promise<Collection | null> {
  const answer = await storeGet<{ collections: StoreCollection[] }>(`/store/collections?handle=${encodeURIComponent(handle)}&limit=1`, call)
  const found = answer.collections.find((c) => c.handle === handle)
  if (!found) return null
  return { id: found.id, title: found.title, handle: found.handle, description: found.description?.trim() || null }
}

/** One collection by its exact handle, or null. A server that cannot answer is an error, never a 404. */
export const findCollection = (handle: string, call: StoreCall = {}) => byHandle(handle, call)

/** One brand by its exact handle, or null (Phase 1: a brand is a store collection). */
export const findBrand = (handle: string, call: StoreCall = {}) => byHandle(handle, call)

/** The collections the owner put in the menu, in the owner's order, for the offer row. A failed read throws (the caller decides). */
export async function listMenuCollections(call: StoreCall = {}): Promise<Array<{ title: string; handle: string }>> {
  const answer = await storeGet<{ collections: StoreCollection[] }>("/store/collections?limit=100", call)
  return answer.collections.filter((c) => c.metadata?.in_menu === true).map(({ title, handle }) => ({ title, handle }))
}

/** One page of a collection's products; `order`, `inStock` and `onSale` as in listProducts (catalogue/products.ts). */
export async function listCollectionProducts(
  page: { collectionId: string; limit: number; offset: number; order?: string; inStock?: boolean; onSale?: boolean },
  call: StoreCall = {},
): Promise<ProductPage> {
  const query = [
    `limit=${page.limit}`,
    `offset=${page.offset}`,
    `collection_id[]=${encodeURIComponent(page.collectionId)}`,
    page.order ? `order=${encodeURIComponent(page.order)}` : "",
    page.inStock ? "in_stock=true" : "",
    page.onSale ? "on_sale=true" : "",
  ].filter(Boolean)
  const answer = await storeGet<{ products: StoreProduct[]; count: number }>(`/store/products?${query.join("&")}`, call)
  return { products: answer.products.map(toCard), total: answer.count }
}
