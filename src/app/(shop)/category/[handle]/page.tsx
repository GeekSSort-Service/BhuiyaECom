import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"
import { shopperAddress } from "@/shop/api/address"
import { findCategory } from "@/shop/catalogue/categories"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { FilterChips } from "@/shop/catalogue/FilterChips"
import { listHref, stateFrom, type ListState } from "@/shop/catalogue/listing"
import { orderParam } from "@/shop/catalogue/sort"
import { SortChips } from "@/shop/catalogue/SortChips"
import { t } from "@/shop/i18n/t"
import { Pagination, pageFrom } from "@/shop/layout/Pagination"
import { PageTitle } from "@/shop/layout/PageTitle"

const PAGE_SIZE = 24

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ page?: string | string[]; sort?: string | string[]; stock?: string | string[]; sale?: string | string[] }> }

const handleOf = (raw: string): string | null => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

const load = cache(async (handle: string) => findCategory(handle, { clientIp: await shopperAddress() }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const handle = handleOf((await params).handle)
  const category = handle ? await load(handle) : null
  return { title: category?.name ?? t("notFound.title") }
}

export default async function CategoryPage({ params, searchParams }: Props) {
  await connection()
  const handle = handleOf((await params).handle)
  const category = handle ? await load(handle) : null
  if (!handle || !category) notFound()
  const query = await searchParams
  const state = stateFrom(query, pageFrom(query.page))
  const { products, total } = await listProducts(
    { limit: PAGE_SIZE, offset: (state.page - 1) * PAGE_SIZE, categoryId: category.id, order: orderParam(state.sort), inStock: state.inStock, onSale: state.onSale },
    { clientIp: await shopperAddress() },
  )
  const base = `/category/${encodeURIComponent(handle)}`
  // one address per order, filters and page; whatever is the default leaves its part out. A change of order or filter starts at page 1.
  const hrefFor = (next: Partial<ListState>) => listHref(base, { ...state, page: 1, ...next })
  // the filters stay on screen when they leave nothing, so the shopper can switch them off
  const controls = total > 0 || state.inStock || state.onSale
  return (
    <>
      <PageTitle>{category.name}</PageTitle>
      {category.children.length > 0 ? (
        <nav className="subcategories" aria-label={t("category.sub")}>
          <ul role="list">
            {category.children.map((child) => (
              <li key={child.id}>
                <a href={`/category/${encodeURIComponent(child.handle)}`}>{child.name}</a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {controls ? <FilterChips value={{ inStock: state.inStock, onSale: state.onSale }} hrefFor={(next) => hrefFor(next)} /> : null}
      {controls ? <SortChips current={state.sort} hrefFor={(sort) => hrefFor({ sort })} /> : null}
      <ProductGrid products={products} label={category.name} emptyText={t("category.empty")} />
      <Pagination page={state.page} pages={Math.ceil(total / PAGE_SIZE)} hrefFor={(n) => hrefFor({ page: n })} />
    </>
  )
}
