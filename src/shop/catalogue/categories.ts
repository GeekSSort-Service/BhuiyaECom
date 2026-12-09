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

/** One category by its handle, top-level or child (the API lists children inside their parent). Null when nobody has that handle. */
export async function findCategory(handle: string, call: StoreCall = {}): Promise<CategoryNode | null> {
  const answer = await storeGet<{ product_categories: StoreCategory[] }>("/store/product-categories", call)
  for (const c of answer.product_categories) {
    if (c.handle === handle) return { id: c.id, name: c.name, handle: c.handle, children: [...(c.category_children ?? [])].sort(byOrder).map(({ id, name, handle }) => ({ id, name, handle })) }
    const child = c.category_children?.find((k) => k.handle === handle)
    if (child) return { id: child.id, name: child.name, handle: child.handle, children: [] }
  }
  return null
}
