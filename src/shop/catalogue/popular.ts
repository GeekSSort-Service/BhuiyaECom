import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import type { CardData } from "./card"
import { listProducts } from "./products"

// What shoppers buy most: the server's ranking (`GET /store/kc/popular`, product ids, best first), as product cards in that order.
// The server sends an empty ranking until it ranks sales (store-phase1.yaml); then there is nothing more to ask.

/** A top list, not a catalogue: the first ones of the ranking, on one page. */
export const POPULAR_LIMIT = 48

export async function listPopular(call: StoreCall = {}): Promise<CardData[]> {
  const { product_ids } = await storeGet<{ product_ids: string[] }>("/store/kc/popular", call)
  const ids = product_ids.slice(0, POPULAR_LIMIT)
  if (ids.length === 0) return []
  // the list comes back newest first; a product that is gone or unpublished is simply not in it
  const { products } = await listProducts({ limit: ids.length, offset: 0, ids }, call)
  const rank = new Map(ids.map((id, index) => [id, index]))
  return [...products].sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0))
}
