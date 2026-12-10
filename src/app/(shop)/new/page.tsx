// New arrivals: every product, newest first (the server's own order). No sort choice: by price it would be the whole catalogue,
// not what is new. Public page; the shopper's address goes with the read for the server's per-address limits.
import type { Metadata } from "next"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import type { ListQuery } from "@/shop/catalogue/collectionPage"
import { FilterChips } from "@/shop/catalogue/FilterChips"
import { ListHeader } from "@/shop/catalogue/ListHeader"
import { listHref, stateFrom, type ListState } from "@/shop/catalogue/listing"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { t } from "@/shop/i18n/t"
import { Pagination, pageFrom } from "@/shop/layout/Pagination"

const PAGE_SIZE = 24

export const metadata: Metadata = { title: t("new.title") }

export default async function NewArrivalsPage({ searchParams }: { searchParams: Promise<ListQuery> }) {
  await connection()
  const query = await searchParams
  // ?sort= means nothing here and never appears in its links
  const state: ListState = { ...stateFrom(query, pageFrom(query.page)), sort: "newest" }
  const { products, total } = await listProducts(
    { limit: PAGE_SIZE, offset: (state.page - 1) * PAGE_SIZE, inStock: state.inStock, onSale: state.onSale },
    { clientIp: await shopperAddress() },
  )
  const hrefFor = (next: Partial<ListState>) => listHref("/new", { ...state, page: 1, ...next })
  const filtered = state.inStock || state.onSale
  return (
    <>
      <ListHeader title={t("new.title")} description={t("new.intro")} />
      {total > 0 || filtered ? <FilterChips value={state} hrefFor={(next) => hrefFor(next)} /> : null}
      <ProductGrid products={products} label={t("new.title")} emptyText={t("new.empty")} />
      <Pagination page={state.page} pages={Math.ceil(total / PAGE_SIZE)} hrefFor={(n) => hrefFor({ page: n })} />
    </>
  )
}
