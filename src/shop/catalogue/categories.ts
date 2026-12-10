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

/** A category page's category: its sub-categories, its department (with the siblings) when it is one, and the owner's picture. */
export type CategoryPlace = CategoryNode & { parent: CategoryNode | null; imageUrl: string | null }

const nodeOf = (c: StoreCategory): CategoryNode => ({
  id: c.id,
  name: c.name,
  handle: c.handle,
  children: [...(c.category_children ?? [])].sort(byOrder).map(({ id, name, handle }) => ({ id, name, handle })),
})
const pictureOf = (c: StoreCategory): string | null => (typeof c.metadata?.kc_image === "string" ? c.metadata.kc_image : null)

/** One category by its handle, top-level or child (the API lists children inside their parent). Null when nobody has that handle. */
export async function findCategory(handle: string, call: StoreCall = {}): Promise<CategoryPlace | null> {
  const all = (await storeGet<{ product_categories: StoreCategory[] }>("/store/product-categories", call)).product_categories
  const own = all.find((c) => c.handle === handle)
  if (own) {
    const parent = own.parent_category_id ? all.find((p) => p.id === own.parent_category_id) : undefined
    return { ...nodeOf(own), parent: parent ? nodeOf(parent) : null, imageUrl: pictureOf(own) }
  }
  // a child the list carries only inside its parent: no picture of its own is known
  for (const c of all) {
    const child = c.category_children?.find((k) => k.handle === handle)
    if (child) return { id: child.id, name: child.name, handle: child.handle, children: [], parent: nodeOf(c), imageUrl: null }
  }
  return null
}
