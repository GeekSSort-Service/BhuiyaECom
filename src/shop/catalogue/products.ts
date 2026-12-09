import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import { toCard, type CardData } from "./card"
import type { StoreProduct } from "./types"

export type ProductPage = { products: CardData[]; total: number }

/** One page of products, newest first. `total` is the real number of matches (the server's `count`), not the page size. */
export async function listProducts(page: { limit: number; offset: number; q?: string; categoryId?: string }, call: StoreCall = {}): Promise<ProductPage> {
  const answer = await storeGet<{ products: StoreProduct[]; count: number }>(`/store/products?limit=${page.limit}&offset=${page.offset}${page.q ? `&q=${encodeURIComponent(page.q)}` : ""}${page.categoryId ? `&category_id[]=${encodeURIComponent(page.categoryId)}` : ""}`, call)
  return { products: answer.products.map(toCard), total: answer.count }
}
