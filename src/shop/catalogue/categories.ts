import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import type { StoreCategory } from "./types"

export type CategoryLink = { id: string; name: string; handle: string }
export type CategoryNode = CategoryLink & { children: CategoryLink[] }

const byOrder = (a: { rank: number; name: string }, b: { rank: number; name: string }) => a.rank - b.rank || a.name.localeCompare(b.name)

/** Top-level categories with their children, in the owner's order (rank), then by name. */
export function buildCategoryTree(categories: StoreCategory[]): CategoryNode[] {
  return categories
    .filter((c) => !c.parent_category_id)
    .sort(byOrder)
    .map((c) => ({
      id: c.id,
      name: c.name,
      handle: c.handle,
      children: [...(c.category_children ?? [])].sort(byOrder).map(({ id, name, handle }) => ({ id, name, handle })),
    }))
}

export async function listCategories(call: StoreCall = {}): Promise<CategoryNode[]> {
  const answer = await storeGet<{ product_categories: StoreCategory[] }>("/store/product-categories", call)
  return buildCategoryTree(answer.product_categories)
}
