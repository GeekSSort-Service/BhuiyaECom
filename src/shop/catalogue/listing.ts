// The address of a list of products (a category or a search): which words, which order, which filters, which page. One address per
// list, so every page works without JavaScript and can be shared. Whatever is the default is left out of the address.
import { sortFrom, type SortKey } from "./sort"

export type Filters = { inStock: boolean; onSale: boolean }
export type ListState = Filters & { sort: SortKey; page: number }

const one = (raw: string | string[] | undefined) => (Array.isArray(raw) ? raw[0] : raw)

/** The filters `?stock=1` and `?sale=1` ask for: on only for exactly "1", the first value when sent twice. */
export function filtersFrom(query: { stock?: string | string[]; sale?: string | string[] }): Filters {
  return { inStock: one(query.stock) === "1", onSale: one(query.sale) === "1" }
}

/** What a list page reads from its address, in one go. */
export function stateFrom(query: { sort?: string | string[]; stock?: string | string[]; sale?: string | string[] }, page: number): ListState {
  return { sort: sortFrom(query.sort), ...filtersFrom(query), page }
}

/** `base` plus what differs from the default. `words` (a search) comes first and is encoded. */
export function listHref(base: string, state: ListState, words?: string): string {
  const parts = [
    words === undefined ? "" : `q=${encodeURIComponent(words)}`,
    state.sort === "newest" ? "" : `sort=${state.sort}`,
    state.inStock ? "stock=1" : "",
    state.onSale ? "sale=1" : "",
    state.page === 1 ? "" : `page=${state.page}`,
  ].filter(Boolean)
  return parts.length ? `${base}?${parts.join("&")}` : base
}
