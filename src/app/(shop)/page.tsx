import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"

const PAGE_SIZE = 24

// Read at request time (never while `next build` runs: the build has no API), so prices and stock are always the server's.
export default async function Home() {
  await connection()
  const { products } = await listProducts({ limit: PAGE_SIZE, offset: 0 }, { clientIp: await shopperAddress() })
  return (
    <>
      <PageTitle>{t("home.title")}</PageTitle>
      <ProductGrid products={products} label={t("home.title")} />
    </>
  )
}
