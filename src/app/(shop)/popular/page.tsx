// Popular: the server's ranking of what shoppers buy most, best first, on one page (catalogue/popular.ts). Until the server ranks
// sales the list is empty and the page says so; the offer row links here only once it is not. Public page.
import type { Metadata } from "next"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { ListHeader } from "@/shop/catalogue/ListHeader"
import { listPopular } from "@/shop/catalogue/popular"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { t } from "@/shop/i18n/t"

export const metadata: Metadata = { title: t("popular.title") }

export default async function PopularPage() {
  await connection()
  const products = await listPopular({ clientIp: await shopperAddress() })
  return (
    <>
      <ListHeader title={t("popular.title")} description={t("popular.intro")} />
      <ProductGrid products={products} label={t("popular.title")} emptyText={t("popular.empty")} />
    </>
  )
}
