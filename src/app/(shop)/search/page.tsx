import type { Metadata } from "next"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"

const PAGE_SIZE = 24
const MAX_WORDS = 100

// Search results are endless and thin pages: keep them out of search engines.
export const metadata: Metadata = { title: t("search.title"), robots: { index: false, follow: true } }

const wordsOf = (q: string | string[] | undefined) => (Array.isArray(q) ? q[0] : (q ?? "")).trim().slice(0, MAX_WORDS)

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  await connection()
  const q = wordsOf((await searchParams).q)
  if (!q) {
    return (
      <>
        <PageTitle>{t("search.title")}</PageTitle>
        <p className="empty">{t("search.prompt")}</p>
      </>
    )
  }
  const { products, total } = await listProducts({ limit: PAGE_SIZE, offset: 0, q }, { clientIp: await shopperAddress() })
  return (
    <>
      <PageTitle>{t("search.results", { q })}</PageTitle>
      {total > 0 && <p className="result-count">{total === 1 ? t("search.one") : t("search.count", { n: String(total) })}</p>}
      <ProductGrid products={products} label={t("search.results", { q })} emptyText={t("search.none", { q })} />
    </>
  )
}
