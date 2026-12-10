import preview from "../../../.storybook/preview"
import { BagButton } from "@/shop/bag/BagButton"
import { BagProviders } from "@/shop/bag/BagProviders"
import { BrandMark } from "@/shop/layout/BrandMark"
import { CategoryBar } from "@/shop/layout/CategoryBar"
import { offerLinks } from "@/shop/layout/offers"
import { SearchForm } from "@/shop/layout/SearchForm"
import { SiteFooter } from "@/shop/layout/SiteFooter"
import { DeliveryLocation } from "@/shop/location/DeliveryLocation"
import { TopBar } from "@/shop/shell/TopBar"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { banner, card, category, samplePoster, sampleImage } from "@/shop/testing/fixtures"
import { Hero } from "./Hero"
import { ProductRail } from "./ProductRail"
import { PromoBanner } from "./PromoBanner"
import { TrustStrip, trustItems } from "./TrustStrip"

// The whole home page as the shop lays it out, from the real components with sample data (the page itself reads the API, so it
// cannot render here). Pictures are drawn placeholders. Order: top strip, header, category list + slides + tiles, trust strip,
// a rail, the deals rail with its poster, a wide strip banner, another rail. Docs: docs/brand-brief.md.
const names = ["Rice", "Eggs", "Bread", "Drinks", "Tinned food", "Cooking oil", "Fruit", "Meat & fish", "Dairy", "Household"]
const handleOf = (name: string) => name.toLowerCase().replace(/\W+/g, "-")
const tiles = names.map((name, i) => ({ id: `c${i}`, name, handle: handleOf(name), imageUrl: null }))
const tree = names.map((name) => category(handleOf(name), name))

const lines: [string, number, number | null][] = [
  ["Rice 5kg", 3290, 3650],
  ["Fresh bread, baked today", 450, null],
  ["Eggs, tray of 30", 2100, 2300],
  ["Bananas 1kg", 350, null],
  ["Tinned fish 425g", 720, 800],
  ["Cooking oil 2L", 2490, null],
  ["Flour 2kg", 890, 990],
  ["Sugar 1kg", 540, null],
]
const products = lines.map(([title, priceMinor, wasMinor], i) =>
  card(i + 1, { title, priceMinor, wasMinor, imageUrl: sampleImage(title.split(" ")[0], i % 2 ? "#FFD97A" : "#F8E3A6") }),
)
const slides = [
  banner({ id: "s1", title: "Weekend savings on rice and flour", image: samplePoster("Weekend savings on rice and flour", 1500, 500), link: "/category/rice" }),
  banner({ id: "s2", title: "Fresh bread every morning", image: samplePoster("Fresh bread every morning", 1500, 500, "#FFFFFF", "#F8E3A6"), link: "/category/bread" }),
]
const strip = banner({
  id: "st1",
  title: "Baked every day at the Bhuiya bakery",
  placement: "strip",
  image: samplePoster("Baked every day at the Bhuiya bakery", 1600, 400, "#F8E3A6", "#FFD97A"),
  link: "/category/bread",
})

function Page({ withSlides }: { withSlides: boolean }) {
  return (
    <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))}>
      <TopBar delivery={<DeliveryLocation />} />
      <header className="site-header">
        <div className="site-header-bar">
          <a className="brand" href="#top">
            <BrandMark />
            <span className="brand-name">Bhuiya</span>
          </a>
          <SearchForm />
          <BagButton />
        </div>
        <CategoryBar categories={tree} links={offerLinks({ popular: true, packs: true, collections: [{ title: "Christmas Table", handle: "christmas-table" }] })} />
      </header>
      <main className="site-main">
        <Hero banners={withSlides ? slides : []} categories={tiles} />
        <TrustStrip items={trustItems()} />
        <ProductRail id="picked" title="Recommended for you" products={products} seeAllHref="#" />
        <ProductRail
          id="deals"
          variant="deal"
          title="Weekend deals"
          products={products.filter((p) => p.wasMinor)}
          chips={[
            { label: "Rice", href: "#rice" },
            { label: "Tinned food", href: "#tinned" },
            { label: "Cooking oil", href: "#oil" },
          ]}
          promo={{ image: samplePoster("Big weekend savings", 480, 880, "#FFD97A", "#F4B63B"), alt: "Big weekend savings", href: "#" }}
        />
        <PromoBanner banner={strip} />
        <ProductRail id="trending" title="Hot and trending right now" products={[...products].reverse()} seeAllHref="#" />
      </main>
      <SiteFooter />
    </BagProviders>
  )
}

const meta = preview.meta({
  title: "Home/HomePage",
  parameters: { layout: "fullscreen" },
  args: { withSlides: true },
  render: (args: { withSlides: boolean }) => <Page {...args} />,
})

/** The owner has uploaded slides and a strip banner. */
export const WithBanners = meta.story()
/** No slides yet: the brand panel fills the slider's place, so the first screen is never empty. */
export const BrandPanel = meta.story({ args: { withSlides: false } })
