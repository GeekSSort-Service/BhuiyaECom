import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import { toCard, type CardData } from "./card"
import { toDetail, type ProductDetail } from "./detail"
import type { StoreProduct } from "./types"

export type ProductPage = { products: CardData[]; total: number }

/** One page of products, newest first unless `order` says otherwise (the server's `order=`: see catalogue/sort.ts). `total` is the real number of matches (the server's `count`), not the page size. */
export async function listProducts(page: { limit: number; offset: number; q?: string; categoryId?: string; order?: string; inStock?: boolean; onSale?: boolean }, call: StoreCall = {}): Promise<ProductPage> {
  const query = `limit=${page.limit}&offset=${page.offset}${page.q ? `&q=${encodeURIComponent(page.q)}` : ""}${page.categoryId ? `&category_id[]=${encodeURIComponent(page.categoryId)}` : ""}${page.order ? `&order=${encodeURIComponent(page.order)}` : ""}${page.inStock ? "&in_stock=true" : ""}${page.onSale ? "&on_sale=true" : ""}`
  const answer = await storeGet<{ products: StoreProduct[]; count: number }>(`/store/products?${query}`, call)
  return { products: answer.products.map(toCard), total: answer.count }
}

/** One product by its exact handle, or null. The server returns the match only, but a different one would be ignored all the same. */
export async function findProduct(handle: string, call: StoreCall = {}): Promise<ProductDetail | null> {
  const answer = await storeGet<{ products: StoreProduct[] }>(`/store/products?handle=${encodeURIComponent(handle)}&limit=1`, call)
  const product = answer.products.find((p) => p.handle === handle)
  return product ? toDetail(product) : null
}
