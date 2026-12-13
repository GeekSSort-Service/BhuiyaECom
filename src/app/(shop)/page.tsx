import { Fragment } from "react"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { optional } from "@/shop/api/optional"
import { listCategories } from "@/shop/catalogue/categories"
import { listProducts } from "@/shop/catalogue/products"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { withSubcategories } from "@/shop/catalogue/scope"
import { t } from "@/shop/i18n/t"
import { listBanners } from "@/shop/home/banners"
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
        optional("a category rail", async () => ({ category, ...(await listProducts({ limit: RAIL_SIZE, offset: 0, categoryId: withSubcategories(category) }, call)) }), null),
      ),
    )
  )
    .filter((rail): rail is NonNullable<typeof rail> => rail !== null && rail.products.length > 0)
    .slice(0, RAILS)
  const tiles = categories.map(({ id, name, handle, children }) => ({ id, name, handle, imageUrl: null, children }))
  // Banner places, in the order a shopper meets them (the Shwapno pattern): the big slides, a wide strip under them, then
  // a tall poster beside the first rail ("deals") and wide strips between the later rails ("strip").
  const promo = banners.find((b) => b.placement === "after_hero" && b.image)
  const poster = banners.find((b) => b.placement === "deals" && b.image)
  const strips = banners.filter((b) => b.placement === "strip" && b.image)
  return (
    <>
      <Hero banners={banners.filter((b) => b.placement === "slide")} categories={tiles} />
      <TrustStrip items={trustItems()} />
      <PromoBanner banner={promo} />
      {rails.map((rail, i) => (
        <Fragment key={rail.category.id}>
          {/* the first rail is the deals panel: the poster beside it and the other categories as links above the row */}
          <ProductRail
            id={rail.category.handle}
            title={rail.category.name}
            products={rail.products}
            seeAllHref={`/category/${rail.category.handle}`}
            variant={i === 0 && poster ? "deal" : "plain"}
            promo={i === 0 && poster ? { image: poster.image, alt: poster.title, href: poster.link } : null}
            chips={
              i === 0 && poster
                ? rails.slice(1).map(({ category }) => ({ label: category.name, href: `/category/${category.handle}` }))
                : []
            }
          />
          <PromoBanner banner={strips[i]} />
        </Fragment>
      ))}
      <section id="products" className="home-section">
        <PageTitle>{t("home.title")}</PageTitle>
        <ProductGrid products={all.products} label={t("home.title")} />
      </section>
    </>
  )
}
