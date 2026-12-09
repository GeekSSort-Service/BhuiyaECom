import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"
import { shopperAddress } from "@/shop/api/address"
import { findProduct } from "@/shop/catalogue/products"
import { ProductView } from "@/shop/catalogue/ProductView"
import { t } from "@/shop/i18n/t"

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
  return <ProductView product={product} />
}
