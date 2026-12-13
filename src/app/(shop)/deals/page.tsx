import type { Metadata } from "next"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import type { ListQuery } from "@/shop/catalogue/collectionPage"
import { ListHeader } from "@/shop/catalogue/ListHeader"
import { listHref, stateFrom, type ListState } from "@/shop/catalogue/listing"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { orderParam } from "@/shop/catalogue/sort"
import { SortChips } from "@/shop/catalogue/SortChips"
import { StockFilter } from "@/shop/catalogue/StockFilter"
import { t } from "@/shop/i18n/t"
import { Pagination, pageFrom } from "@/shop/layout/Pagination"

const PAGE_SIZE = 24

export const metadata: Metadata = { title: t("deals.title") }

export default async function DealsPage({ searchParams }: { searchParams: Promise<ListQuery> }) {
  await connection()
  const query = await searchParams
  // everything here is on sale: ?sale= means nothing on this page and never appears in its links
  const state: ListState = { ...stateFrom(query, pageFrom(query.page)), onSale: false }
  const { products, total } = await listProducts(
    { limit: PAGE_SIZE, offset: (state.page - 1) * PAGE_SIZE, order: orderParam(state.sort), inStock: state.inStock, onSale: true },
    { clientIp: await shopperAddress() },
  )
  const hrefFor = (next: Partial<ListState>) => listHref("/deals", { ...state, page: 1, ...next })
  const controls = total > 0 || state.inStock
  return (
    <>
      <ListHeader title={t("deals.title")} description={t("deals.intro")} />
      {controls ? <StockFilter inStock={state.inStock} href={hrefFor({ inStock: !state.inStock })} /> : null}
      {controls ? <SortChips current={state.sort} hrefFor={(sort) => hrefFor({ sort })} /> : null}
      <ProductGrid products={products} label={t("deals.title")} emptyText={t("deals.empty")} />
      <Pagination page={state.page} pages={Math.ceil(total / PAGE_SIZE)} hrefFor={(n) => hrefFor({ page: n })} />
    </>
  )
}
