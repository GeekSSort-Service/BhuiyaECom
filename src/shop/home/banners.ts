import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import type { Banner } from "./types"

/**
 * A banner's link as an address of this shop. The API's older shapes (/categories/x, /products/x, /store) become ours; a full https
 * address stays; anything else (script or data addresses, "//host", empty) is dropped, because the owner types these links.
 */
export function shopLink(link: string | null | undefined): string | null {
  const value = link?.trim()
  if (!value) return null
  if (value === "/store") return "/"
  if (value.startsWith("/categories/")) return `/category/${value.slice("/categories/".length)}`
  if (value.startsWith("/products/")) return `/product/${value.slice("/products/".length)}`
  if (value.startsWith("/") && !value.startsWith("//")) return value
  return /^https:\/\//i.test(value) ? value : null
}

export async function listBanners(call: StoreCall = {}): Promise<Banner[]> {
  const answer = await storeGet<{ banners: Banner[] }>("/store/banners", call)
  return answer.banners.map((b) => ({ ...b, link: shopLink(b.link) }))
}
