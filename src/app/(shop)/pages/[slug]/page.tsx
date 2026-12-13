// An owner-written page (public): About, Terms, Privacy... read from the store API by its slug; the shop's 404 when there is none.
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { cache } from "react"
import { shopperAddress } from "@/shop/api/address"
import { t } from "@/shop/i18n/t"
import { SHOP_TIME_ZONE } from "@/shop/order/time"
import { findPage } from "@/shop/pages/pages"
import { OwnerPageView } from "@/shop/pages/OwnerPageView"

type Props = { params: Promise<{ slug: string }> }

/** A malformed percent-encoding is simply not a page. */
const slugOf = (raw: string): string | null => {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

// one read for the page and its tab title (React caches it for the length of the request)
const load = cache(async (slug: string) => findPage(slug, { clientIp: await shopperAddress() }))

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const slug = slugOf((await params).slug)
  const page = slug ? await load(slug) : null
  return { title: page ? page.title : t("notFound.title") }
}

export default async function OwnerPage({ params }: Props) {
  await connection()
  const slug = slugOf((await params).slug)
  const page = slug ? await load(slug) : null
  if (!page) notFound()
  return <OwnerPageView page={page} timeZone={SHOP_TIME_ZONE} />
}
