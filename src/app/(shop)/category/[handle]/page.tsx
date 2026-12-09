import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"
import { shopperAddress } from "@/shop/api/address"
import { findCategory } from "@/shop/catalogue/categories"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { t } from "@/shop/i18n/t"
import { Pagination, pageFrom } from "@/shop/layout/Pagination"
import { PageTitle } from "@/shop/layout/PageTitle"

const PAGE_SIZE = 24

type Props = { params: Promise<{ handle: string }>; searchParams: Promise<{ page?: string | string[] }> }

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
  const page = pageFrom((await searchParams).page)
  const { products, total } = await listProducts({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, categoryId: category.id }, { clientIp: await shopperAddress() })
  const base = `/category/${encodeURIComponent(handle)}`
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
      <ProductGrid products={products} label={category.name} emptyText={t("category.empty")} />
      <Pagination page={page} pages={Math.ceil(total / PAGE_SIZE)} hrefFor={(n) => (n === 1 ? base : `${base}?page=${n}`)} />
    </>
  )
}
