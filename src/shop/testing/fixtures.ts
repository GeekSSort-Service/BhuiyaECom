// Sample data for tests and for the component gallery: the shapes the components take, with sensible defaults. A test passes only
// what it cares about, so it says what it is about.
import type { CardData } from "@/shop/catalogue/card"
import type { CategoryNode } from "@/shop/catalogue/categories"
import type { ProductDetail } from "@/shop/catalogue/detail"
import type { Banner } from "@/shop/home/types"

const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")

/** A drawn square picture as a data address: a tinted tile with the label on it. For the gallery and tests, never for real products. */
export function sampleImage(label: string, color = "#F7791F", size = 400): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400">` +
    `<rect width="400" height="400" fill="#fff"/><circle cx="200" cy="190" r="120" fill="${escapeXml(color)}"/>` +
    `<text x="200" y="205" font-family="sans-serif" font-size="40" font-weight="700" text-anchor="middle" fill="#241811">${escapeXml(label)}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

export function card(n = 1, over: Partial<CardData> = {}): CardData {
  return {
    id: `prod_${n}`, handle: `product-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 1000, wasMinor: null,
    currencyCode: "pgk", fromPrice: false, soldOut: false, variantId: `variant_${n}`,
    ...over,
  }
}

export const cards = (count: number, over: Partial<CardData> = {}): CardData[] => Array.from({ length: count }, (_, i) => card(i + 1, over))

export function category(handle: string, name: string, children: CategoryNode["children"] = []): CategoryNode {
  return { id: `pcat_${handle}`, name, handle, children }
}

export function banner(over: Partial<Banner> = {}): Banner {
  return {
    id: "banner_1", title: "Fruit week", image: sampleImage("Fruit week", "#FFBE3D", 800), image_mobile: null, link: "/category/fruit",
    button_label: null, placement: "slide",
    ...over,
  }
}

export function detail(over: Partial<ProductDetail> = {}): ProductDetail {
  return {
    id: "prod_1", handle: "product", title: "Product", subtitle: null, description: null, images: [], categories: [], currencyCode: "pgk",
    soldOut: false, hasChoice: false,
    variants: [{ id: "variant_1", title: "one", priceMinor: 1000, wasMinor: null, soldOut: false, maxQuantity: 100 }],
    ...over,
  }
}
