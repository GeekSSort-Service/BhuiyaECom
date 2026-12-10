// Sample data for tests and for the component gallery: the shapes the components take, with sensible defaults. A test passes only
// what it cares about, so it says what it is about.
import type { CardData } from "@/shop/catalogue/card"
import type { CategoryNode } from "@/shop/catalogue/categories"
import type { ProductDetail } from "@/shop/catalogue/detail"
import { readPageDetails } from "@/shop/catalogue/pageDetails"
import type { Banner } from "@/shop/home/types"

const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;")

/** A drawn square picture as a data address: a tinted tile with the label on it. For the gallery and tests, never for real products. */
export function sampleImage(label: string, color = "#F4B63B", size = 400): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 400 400">` +
    `<rect width="400" height="400" fill="#fff"/><circle cx="200" cy="190" r="120" fill="${escapeXml(color)}"/>` +
    `<text x="200" y="205" font-family="sans-serif" font-size="40" font-weight="700" text-anchor="middle" fill="#1D1D1F">${escapeXml(label)}</text></svg>`
  return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

/** A drawn banner or poster of any shape: a gold gradient with big words, for stories and tests, never for the real shop. */
export function samplePoster(label: string, width: number, height: number, from = "#FFF4D6", to = "#FFD97A"): string {
  // a wide banner is one line of words; a tall poster is one word to a line
  const words = width > height * 1.6 ? [label] : label.split(" ")
  const size = Math.round(Math.min(height / (words.length + 1), (width * 0.84) / Math.max(5, ...words.map((w) => w.length * 0.62))))
  const lines = words
    .map((word, i) => `<text x="${Math.round(width * 0.08)}" y="${Math.round(height / 2 + (i - (words.length - 1) / 2) * size * 1.1 + size * 0.35)}" font-family="sans-serif" font-size="${size}" font-weight="800" fill="#1D1D1F">${escapeXml(word)}</text>`)
    .join("")
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs>` +
    `<rect width="${width}" height="${height}" fill="url(#g)"/>${lines}</svg>`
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
    id: "banner_1", title: "Fruit week", image: sampleImage("Fruit week", "#FFD97A", 800), image_mobile: null, link: "/category/fruit",
    button_label: null, placement: "slide",
    ...over,
  }
}

export function detail(over: Partial<ProductDetail> = {}): ProductDetail {
  return {
    id: "prod_1", handle: "product", title: "Product", subtitle: null, description: null, images: [], categories: [], currencyCode: "pgk",
    soldOut: false, hasChoice: false,
    variants: [{ id: "variant_1", title: "one", priceMinor: 1000, wasMinor: null, soldOut: false, maxQuantity: 100 }],
    sku: null, about: readPageDetails(undefined),
    ...over,
  }
}

/** The owner's page details, as the store API sends them (`kc_*` keys). */
export const richDetails = {
  kc_highlights: "Long grain | Each grain stays separate and fluffy.\nCleaned and checked before it is packed",
  kc_who: "Families who cook rice every day.",
  kc_how_to_use: "Rinse the rice twice in cold water.\nBoil, then simmer for 12 minutes.",
  kc_ingredients: "Long grain white rice\nVitamin B1: keeps the rice nourishing",
  kc_warnings: "Keep in a cool, dry place. Close the bag after opening.",
  kc_net_qty: "5 kg", kc_origin: "Thailand", kc_importer: "Bhuiya Group of Companies", kc_batch: "RC-26-1204",
  kc_faq: [{ q: "Does the rice need washing?", a: "Yes. Rinse it twice before cooking." }, { q: "How long does a bag keep?", a: "Up to 12 months, kept dry and cool." }],
}
