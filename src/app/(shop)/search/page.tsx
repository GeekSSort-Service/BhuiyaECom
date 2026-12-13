import type { Metadata } from "next"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { t } from "@/shop/i18n/t"
import { Pagination, pageFrom } from "@/shop/layout/Pagination"
import { PageTitle } from "@/shop/layout/PageTitle"
import { FilterChips } from "@/shop/catalogue/FilterChips"
import { listHref, stateFrom, type ListState } from "@/shop/catalogue/listing"
import { orderParam } from "@/shop/catalogue/sort"
import { SortChips } from "@/shop/catalogue/SortChips"

const PAGE_SIZE = 24
const MAX_WORDS = 100

// Search results are endless and thin pages: keep them out of search engines.
export const metadata: Metadata = { title: t("search.title"), robots: { index: false, follow: true } }

const wordsOf = (q: string | string[] | undefined) => (Array.isArray(q) ? q[0] : (q ?? "")).trim().slice(0, MAX_WORDS)

type Query = { q?: string | string[]; sort?: string | string[]; page?: string | string[]; stock?: string | string[]; sale?: string | string[] }

export default async function SearchPage({ searchParams }: { searchParams: Promise<Query> }) {
  await connection()
  const query = await searchParams
  const q = wordsOf(query.q)
  if (!q) {
    return (
      <>
        <PageTitle>{t("search.title")}</PageTitle>
        <p className="empty">{t("search.prompt")}</p>
      </>
    )
  }
  const state = stateFrom(query, pageFrom(query.page))
  const { products, total } = await listProducts(
    { limit: PAGE_SIZE, offset: (state.page - 1) * PAGE_SIZE, q, order: orderParam(state.sort), inStock: state.inStock, onSale: state.onSale },
    { clientIp: await shopperAddress() },
  )
  // one address per words, order, filters and page; whatever is the default leaves its part out. A change of order or filter starts at page 1.
  const hrefFor = (next: Partial<ListState>) => listHref("/search", { ...state, page: 1, ...next }, q)
  // the filters stay on screen when they leave nothing, so the shopper can switch them off
  const controls = total > 0 || state.inStock || state.onSale
  return (
    <>
      <PageTitle>{t("search.results", { q })}</PageTitle>
      {total > 0 && <p className="result-count">{total === 1 ? t("search.one") : t("search.count", { n: String(total) })}</p>}
      {controls ? <FilterChips value={{ inStock: state.inStock, onSale: state.onSale }} hrefFor={(next) => hrefFor(next)} /> : null}
      {controls ? <SortChips current={state.sort} hrefFor={(sort) => hrefFor({ sort })} /> : null}
      <ProductGrid products={products} label={t("search.results", { q })} emptyText={t("search.none", { q })} />
      <Pagination page={state.page} pages={Math.ceil(total / PAGE_SIZE)} hrefFor={(n) => hrefFor({ page: n })} />
    </>
  )
}
