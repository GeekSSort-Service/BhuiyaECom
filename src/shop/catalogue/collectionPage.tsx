import "server-only"
import { shopperAddress } from "@/shop/api/address"
import type { TextKey } from "@/shop/i18n/en"
import { t } from "@/shop/i18n/t"
import { Pagination, pageFrom } from "@/shop/layout/Pagination"
import { listCollectionProducts, type Collection } from "./collections"
import { FilterChips } from "./FilterChips"
import { ListHeader } from "./ListHeader"
import { listHref, stateFrom, type ListState } from "./listing"
import { ProductGrid } from "./ProductGrid"
import { orderParam } from "./sort"
import { SortChips } from "./SortChips"

const PAGE_SIZE = 24

export type ListQuery = { page?: string | string[]; sort?: string | string[]; stock?: string | string[]; sale?: string | string[] }

/** Decoded `[slug]`, or null for one that is not valid percent-encoding (the page is then a 404). */
export function slugOf(raw: string): string | null {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

/**
 * The body of a collection or brand page: header, filters, sort, products, pages. A plain async function rather than an async
 * component, so the page awaits it and its tests can render the result. `base` is the page's own address.
 */
export async function collectionPage(collection: Collection, base: string, query: ListQuery, emptyText: TextKey) {
  const state = stateFrom(query, pageFrom(query.page))
  const { products, total } = await listCollectionProducts(
    { collectionId: collection.id, limit: PAGE_SIZE, offset: (state.page - 1) * PAGE_SIZE, order: orderParam(state.sort), inStock: state.inStock, onSale: state.onSale },
    { clientIp: await shopperAddress() },
  )
  // a change of order or filter starts at page 1; the filters stay on screen when they leave nothing, so they can be switched off
  const hrefFor = (next: Partial<ListState>) => listHref(base, { ...state, page: 1, ...next })
  const controls = total > 0 || state.inStock || state.onSale
  return (
    <>
      <ListHeader title={collection.title} description={collection.description} />
      {controls ? <FilterChips value={{ inStock: state.inStock, onSale: state.onSale }} hrefFor={(next) => hrefFor(next)} /> : null}
      {controls ? <SortChips current={state.sort} hrefFor={(sort) => hrefFor({ sort })} /> : null}
      <ProductGrid products={products} label={collection.title} emptyText={t(emptyText)} />
      <Pagination page={state.page} pages={Math.ceil(total / PAGE_SIZE)} hrefFor={(n) => hrefFor({ page: n })} />
    </>
  )
}
