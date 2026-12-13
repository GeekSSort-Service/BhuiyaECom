import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"
import { shopperAddress } from "@/shop/api/address"
import { collectionPage, slugOf, type ListQuery } from "@/shop/catalogue/collectionPage"
import { findBrand } from "@/shop/catalogue/collections"
import { t } from "@/shop/i18n/t"

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<ListQuery> }

const load = cache(async (handle: string) => findBrand(handle, { clientIp: await shopperAddress() }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const handle = slugOf((await params).slug)
  const brand = handle ? await load(handle) : null
  return { title: brand?.title ?? t("notFound.title") }
}

export default async function BrandPage({ params, searchParams }: Props) {
  await connection()
  const handle = slugOf((await params).slug)
  const brand = handle ? await load(handle) : null
  if (!handle || !brand) notFound()
  return collectionPage(brand, `/brands/${encodeURIComponent(handle)}`, await searchParams, "brand.empty")
}
