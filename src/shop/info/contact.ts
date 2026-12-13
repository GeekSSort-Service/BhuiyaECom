import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import type { HelpContactProps } from "./HelpContact"

// The shop's contact details the owner set in Settings, from GET /store/kc/shop-details ("" = not set). Only what is set is
// passed on; the Bangla keys (*_bn) are ignored (English first, RULES 1b). A failed read is "no contact block", never an error.

const SOCIAL_NETWORKS = ["facebook", "instagram", "youtube", "tiktok"] as const
export type SocialNetwork = (typeof SOCIAL_NETWORKS)[number]
export type SocialLink = { network: SocialNetwork; href: string }

/** What the footer shows of the owner's settings: each part only when it is set. */
export type ShopProfile = { contact: HelpContactProps | null; socials: SocialLink[]; tagline: string }

type StoreShopDetails = Partial<Record<"phone" | "email" | "address" | "area_en" | "map_url" | "hours_en" | "tagline_en" | SocialNetwork, unknown>>

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

async function readDetails(call: StoreCall): Promise<StoreShopDetails> {
  return (await storeGet<{ shop_details?: StoreShopDetails }>("/store/kc/shop-details", call)).shop_details ?? {}
}

function contactOf(details: StoreShopDetails): HelpContactProps | null {
  const contact: HelpContactProps = {}
  const phone = text(details.phone)
  const dialable = phone.replace(/[^\d+]/g, "")
  if (/\d/.test(dialable)) contact.phone = { label: phone, href: `tel:${dialable}` }
  const email = text(details.email)
  if (email) contact.email = email
  const hours = text(details.hours_en)
  if (hours) contact.hours = hours
  const address = [text(details.address), text(details.area_en)].filter(Boolean).join(", ")
  if (address) contact.address = address
  // a link from settings is shown only when it is https (the server promises it; this does not rely on that)
  const map = text(details.map_url)
  if (map.startsWith("https://")) contact.mapUrl = map
  return Object.keys(contact).length > 0 ? contact : null
}

export async function readShopContact(call: StoreCall = {}): Promise<HelpContactProps | null> {
  try {
    return contactOf(await readDetails(call))
  } catch {
    return null
  }
}

/** The contact, the social links and the owner's tagline in one read. Throws when the API fails (the caller decides). */
export async function readShopProfile(call: StoreCall = {}): Promise<ShopProfile> {
  const details = await readDetails(call)
  const socials = SOCIAL_NETWORKS.map((network) => ({ network, href: text(details[network]) })).filter((link) => link.href.startsWith("https://"))
  return { contact: contactOf(details), socials, tagline: text(details.tagline_en) }
}
