import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { optional } from "@/shop/api/optional"
import { listCategories } from "@/shop/catalogue/categories"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { t } from "@/shop/i18n/t"
import { listBanners } from "@/shop/home/banners"
import { CategoryTiles } from "@/shop/home/CategoryTiles"
import { Hero } from "@/shop/home/Hero"
import { ProductRail } from "@/shop/home/ProductRail"
import { PromoBanner } from "@/shop/home/PromoBanner"
import { TrustStrip, trustItems } from "@/shop/home/TrustStrip"
import { PageTitle } from "@/shop/layout/PageTitle"

const PAGE_SIZE = 24
const RAIL_SIZE = 12
/** Categories tried for a rail (one may be empty) and rails shown. */
const RAIL_CANDIDATES = 4
const RAILS = 3

// Read at request time (never while `next build` runs: the build has no API), so prices and stock are always the server's.
// Only the products are required. Banners, the category list and the rails decorate the page: when one cannot be read the page
// still works and the reason is logged.
export default async function Home() {
  await connection()
  const call = { clientIp: await shopperAddress() }
  const [all, banners, categories] = await Promise.all([
    listProducts({ limit: PAGE_SIZE, offset: 0 }, call),
    optional("the banners", () => listBanners(call), []),
    optional("the categories", () => listCategories(call), []),
  ])
  const rails = (
    await Promise.all(
      categories.slice(0, RAIL_CANDIDATES).map((category) =>
        optional("a category rail", async () => ({ category, ...(await listProducts({ limit: RAIL_SIZE, offset: 0, categoryId: category.id }, call)) }), null),
      ),
    )
  )
    .filter((rail): rail is NonNullable<typeof rail> => rail !== null && rail.products.length > 0)
    .slice(0, RAILS)
  const tiles = categories.map(({ id, name, handle }) => ({ id, name, handle, imageUrl: null }))
  const promo = banners.find((b) => b.placement === "after_hero" && b.image)
  return (
    <>
      <Hero banners={banners.filter((b) => b.placement === "slide")} categories={tiles} />
      <CategoryTiles categories={tiles} />
      <TrustStrip items={trustItems()} />
      <PromoBanner banner={promo} />
      {rails.map((rail) => (
        <ProductRail key={rail.category.id} id={rail.category.handle} title={rail.category.name} products={rail.products} seeAllHref={`/category/${rail.category.handle}`} />
      ))}
      <section id="products" className="home-section">
        <PageTitle>{t("home.title")}</PageTitle>
        <ProductGrid products={all.products} label={t("home.title")} />
      </section>
    </>
  )
}
