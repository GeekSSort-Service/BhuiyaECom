import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"
import { shopperAddress } from "@/shop/api/address"
import { findProduct, listProducts } from "@/shop/catalogue/products"
import { breadcrumbJsonLd, JsonLd, productJsonLd } from "@/shop/catalogue/jsonld"
import { ProductView } from "@/shop/catalogue/ProductView"
import { t } from "@/shop/i18n/t"
import { helpfulAction, writeReviewAction } from "@/shop/reviews/actions"
import { listBundles } from "@/shop/bundles/bundles"
import { listReviews } from "@/shop/reviews/reviews"

type Props = { params: Promise<{ handle: string }> }

/** The address may carry a percent-encoded handle; a malformed one is simply not a product. */
const handleOf = (raw: string): string | null => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

// One read for the page and its tab title (React caches it for the length of the request).
const load = cache(async (handle: string) => findProduct(handle, { clientIp: await shopperAddress() }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const handle = handleOf((await params).handle)
  const product = handle ? await load(handle) : null
  if (!product) return { title: t("notFound.title") }
  return { title: product.title, description: product.description?.slice(0, 160) }
}

export default async function ProductPage({ params }: Props) {
  await connection()
  const handle = handleOf((await params).handle)
  const product = handle ? await load(handle) : null
  if (!product) notFound()
  const clientIp = await shopperAddress()
  const first = product.categories[0]
  // more from the same category; a failed read only means the row is left out
  const [related, reviews, bundles] = await Promise.all([
    first
      ? listProducts({ limit: 13, offset: 0, categoryId: first.id }, { clientIp })
          .then((page) => page.products.filter((p) => p.id !== product.id).slice(0, 12))
          .catch(() => [])
      : [],
    // null when they could not be read: the section is then left out
    listReviews(product.id, { clientIp }),
    listBundles(product.id, { clientIp }),
  ])
  // the shop's public address (SITE_URL, no trailing slash): without it the links are left out of the data
  const siteUrl = process.env.SITE_URL?.replace(/\/+$/, "") || undefined
  return (
    <>
      <JsonLd data={productJsonLd(product, { siteUrl, rating: reviews?.summary })} />
      <JsonLd data={breadcrumbJsonLd(product, { siteUrl })} />
      <ProductView product={product} related={related} bundles={bundles} reviews={reviews ?? undefined} reviewActions={{ write: writeReviewAction, vote: helpfulAction }} />
    </>
  )
}
