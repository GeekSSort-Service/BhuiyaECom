// How a list of products can be ordered, in the address (?sort=) and in what the server is asked (order=). The words are the shop's
// own: the server only knows created_at and price. The first choice is the default, which has no ?sort= (one address per page).
import type { TextKey } from "@/shop/i18n/en"

export type SortKey = "newest" | "price-low" | "price-high"

export const SORTS: ReadonlyArray<{ key: SortKey; label: TextKey; order: string | undefined }> = [
  { key: "newest", label: "sort.newest", order: undefined },
  { key: "price-low", label: "sort.priceLow", order: "price" },
  { key: "price-high", label: "sort.priceHigh", order: "-price" },
]

/** The sort `?sort=` names: the first value when sent twice, and the default for anything that is not a known choice. */
export function sortFrom(raw: string | string[] | undefined): SortKey {
  const value = Array.isArray(raw) ? raw[0] : raw
  return SORTS.find((s) => s.key === value)?.key ?? "newest"
}

/** What to ask the server for: nothing for the default (its own default is newest first). */
export function orderParam(key: SortKey): string | undefined {
  return SORTS.find((s) => s.key === key)?.order
}
