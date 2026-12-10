// What search engines read about a product (schema.org, as JSON-LD): the product with its price and whether it can be bought, its
// rating when there are reviews, and the breadcrumb trail. Server-safe and pure: nothing here calls the API. Only what the page truly
// shows goes in (a price the shopper cannot pay, or a rating nobody gave, would be a lie to the search engine).
import { t } from "@/shop/i18n/t"
import type { ProductDetail } from "./detail"

type Options = { /** The shop's address, no trailing slash: links are left out without it (a relative link is no use to a crawler). */ siteUrl?: string }

const decimal = (minor: number) => (minor / 100).toFixed(2)
const IN_STOCK = "https://schema.org/InStock"
const OUT_OF_STOCK = "https://schema.org/OutOfStock"
const link = (siteUrl: string | undefined, path: string) => (siteUrl ? `${siteUrl}${path}` : undefined)

export function productJsonLd(product: ProductDetail, { siteUrl, rating }: Options & { rating?: { average: number; count: number } }) {
  const prices = (product.variants.some((v) => !v.soldOut) ? product.variants.filter((v) => !v.soldOut) : product.variants).map((v) => v.priceMinor)
  const currency = product.currencyCode.toUpperCase()
  const availability = product.soldOut ? OUT_OF_STOCK : IN_STOCK
  const url = link(siteUrl, `/product/${product.handle}`)
  const offers = product.hasChoice
    ? { "@type": "AggregateOffer", lowPrice: decimal(Math.min(...prices)), highPrice: decimal(Math.max(...prices)), priceCurrency: currency, offerCount: product.variants.length, availability }
    : { "@type": "Offer", price: decimal(prices[0] ?? 0), priceCurrency: currency, availability, ...(url ? { url } : {}) }
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.title,
    ...(product.description ? { description: product.description } : {}),
    ...(product.sku ? { sku: product.sku } : {}),
    ...(product.images.length > 0 ? { image: product.images.map((i) => i.url) } : {}),
    ...(url ? { url } : {}),
    offers,
    ...(rating && rating.count > 0 ? { aggregateRating: { "@type": "AggregateRating", ratingValue: String(Math.round(rating.average * 10) / 10), reviewCount: rating.count } } : {}),
  }
}

export function breadcrumbJsonLd(product: ProductDetail, { siteUrl }: Options) {
  const trail = [
    { name: t("nav.home"), path: "/" },
    ...product.categories.slice(0, 1).map((c) => ({ name: c.name, path: `/category/${c.handle}` })),
    { name: product.title, path: `/product/${product.handle}` },
  ]
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: trail.map((step, i) => ({ "@type": "ListItem" as const, position: i + 1, name: step.name, item: link(siteUrl, step.path) })),
  }
}

/** One <script type="application/ld+json">. "<" is written as \u003c so that nothing in the data can close the script early. */
export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />
}
