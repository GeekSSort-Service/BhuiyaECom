import type { ReactNode } from "react"
import { Price } from "@/shop/catalogue/Price"
import { ProductGrid } from "@/shop/catalogue/ProductGrid"
import { CategoryTiles } from "@/shop/home/CategoryTiles"
import { Hero } from "@/shop/home/Hero"
import { ProductRail } from "@/shop/home/ProductRail"
import { PromoBanner } from "@/shop/home/PromoBanner"
import { TrustStrip, trustItems } from "@/shop/home/TrustStrip"
import { Pagination } from "@/shop/layout/Pagination"
import { banner, card, cards, sampleImage } from "@/shop/testing/fixtures"
import { actionSections } from "./basics-actions"
import { bagSections } from "./bag"
import { buySections } from "./buy"
import { checkoutSections } from "./checkout"
import { orderSections } from "./order"
import { displaySections } from "./basics-display"
import { formSections } from "./forms"
import { shellSections } from "./shell"

export type GallerySection = { id: string; title: string; /** One line: what to look at. */ note?: string; render: () => ReactNode }

const pictured = (n: number, label: string, color: string, over = {}) => card(n, { imageUrl: sampleImage(label, color), title: `${label} sample`, ...over })
const tiles = ["Fruit", "Vegetables", "Fish & Meat", "Eggs", "Dairy & Milk", "Bakery"].map((name, i) => ({ id: `t${i}`, name, handle: name.toLowerCase(), imageUrl: null }))

// To add a component: add one entry here (id, title, what to look at, render). Show every state it has; the gallery test and the
// accessibility check then cover it at both widths. Keep the sample data in src/shop/testing/fixtures.ts.
export const gallerySections: GallerySection[] = [
  {
    id: "product-card",
    title: "Product card",
    note: "Normal, on sale, from-price, sold out, no picture, a long name.",
    render: () => (
      <ProductGrid
        label="Product card states"
        products={[
          pictured(1, "Rice", "#E8D2A6"),
          pictured(2, "Banana", "#FFD23F", { wasMinor: 1500, priceMinor: 1000 }),
          pictured(3, "Milk", "#9CC8F0", { fromPrice: true }),
          pictured(4, "Bread", "#C99A5B", { soldOut: true, variantId: null }),
          card(5, { title: "A product with no picture yet" }),
          pictured(6, "Tea", "#2E7D32", { title: "A very long product name that has to wrap onto two or three lines in the card" }),
        ]}
      />
    ),
  },
  {
    id: "price",
    title: "Price",
    note: "Plain, with an old price (named for a screen reader), from-price, and with a unit.",
    render: () => (
      <div style={{ display: "grid", gap: "0.75rem" }}>
        <Price minor={1250} currencyCode="pgk" />
        <Price minor={1000} currencyCode="pgk" wasMinor={1500} />
        <Price minor={990} currencyCode="pgk" from />
        <Price minor={250} currencyCode="pgk" unit="per 100 g" />
        <Price minor={1800} currencyCode="pgk" wasMinor={2200} unit="per kg" />
      </div>
    ),
  },
  {
    id: "product-rail",
    title: "Product rails",
    note: "The plain rail and the deal rail with chips and a tall picture; the arrows appear when the row overflows.",
    render: () => (
      <>
        <ProductRail id="gallery-plain" title="Fresh this week" products={cards(8).map((c, i) => ({ ...c, imageUrl: sampleImage(`Item ${i + 1}`, "#FFBE3D") }))} seeAllHref="/search?q=fresh" />
        <ProductRail
          id="gallery-deal"
          variant="deal"
          title="This week's deals"
          products={cards(7, { wasMinor: 1400, priceMinor: 1000 })}
          chips={[{ label: "All", href: "#deal-all", current: true }, { label: "Rice", href: "#deal-rice" }, { label: "Oil", href: "#deal-oil" }]}
          promo={{ image: sampleImage("Deals", "#FFBE3D", 480), alt: "Save on staples", href: "/search?q=staples" }}
        />
      </>
    ),
  },
  { id: "hero-brand", title: "Hero: brand panel", note: "Shown when the owner has no slides yet.", render: () => <Hero banners={[]} categories={tiles} /> },
  {
    id: "hero-slides",
    title: "Hero: slides",
    note: "Two slides: buttons, dots, no autoplay.",
    render: () => <Hero banners={[banner(), banner({ id: "banner_2", title: "Dairy week", image: sampleImage("Dairy week", "#9CC8F0", 800) })]} />,
  },
  { id: "category-tiles", title: "Category tiles", note: "Drawn tiles for categories with no picture.", render: () => <CategoryTiles categories={tiles} /> },
  { id: "trust-strip", title: "Trust strip", render: () => <TrustStrip items={trustItems()} /> },
  { id: "promo-banner", title: "Promo banner", render: () => <PromoBanner banner={banner({ placement: "after_hero", image: sampleImage("Cook something new", "#FFBE3D", 800) })} /> },
  { id: "pagination", title: "Pagination", render: () => <Pagination page={2} pages={5} hrefFor={(n) => `#page-${n}`} /> },
  // the UI basics (src/shop/ui), in three files to keep each short
  ...actionSections,
  ...displaySections,
  ...formSections,
  // the shop shell (src/shop/shell): menus, bars, rails, zoom, notices
  ...shellSections,
  ...bagSections,
  ...buySections,
  // checkout and orders (src/shop/checkout, src/shop/order)
  ...checkoutSections,
  ...orderSections,
]
