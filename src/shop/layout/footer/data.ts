import "server-only"
import { listCategories, type CategoryLink, type CategoryNode } from "@/shop/catalogue/categories"
import { readShopProfile, type ShopProfile } from "@/shop/info/contact"
import { cachedRead } from "../cachedRead"

// What the footer shows beyond its fixed links: the top categories and the owner's contact details. Every page shows the
// footer, so each part is read through a one-minute cache for the whole server (like legal.ts), not once per visitor.
// A failed read shows the part empty, is not kept (a hiccup must not hide it for a minute) and never breaks the page.

/** How many top-level categories the footer's Shop column lists before "All categories". */
export const FOOTER_CATEGORIES = 6
export type FooterData = { categories: CategoryLink[]; profile: ShopProfile }

type Deps = { readCategories: () => Promise<CategoryNode[]>; readProfile: () => Promise<ShopProfile>; now: () => number }

const NO_PROFILE: ShopProfile = { contact: null, socials: [], tagline: "" }

export function createFooterReader({ readCategories, readProfile, now }: Deps): () => Promise<FooterData> {
  const categories = cachedRead(async () => (await readCategories()).slice(0, FOOTER_CATEGORIES).map(({ id, name, handle }) => ({ id, name, handle })), [], now)
  const profile = cachedRead(readProfile, NO_PROFILE, now)
  return async () => {
    const [list, details] = await Promise.all([categories(), profile()])
    return { categories: list, profile: details }
  }
}

/** The layout's read: never throws. */
export const footerData = createFooterReader({ readCategories: () => listCategories(), readProfile: () => readShopProfile(), now: Date.now })
