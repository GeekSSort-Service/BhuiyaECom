import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import type { HelpContactProps } from "./HelpContact"

// The shop's contact details the owner set in Settings, from GET /store/kc/shop-details ("" = not set). Only what is set is
// passed on; the Bangla keys (*_bn) are ignored (English first, RULES 1b). A failed read is "no contact block", never an error.

type StoreShopDetails = Partial<Record<"phone" | "email" | "address" | "area_en" | "map_url" | "hours_en", unknown>>

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "")

export async function readShopContact(call: StoreCall = {}): Promise<HelpContactProps | null> {
  let details: StoreShopDetails
  try {
    details = (await storeGet<{ shop_details?: StoreShopDetails }>("/store/kc/shop-details", call)).shop_details ?? {}
  } catch {
    return null
  }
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
