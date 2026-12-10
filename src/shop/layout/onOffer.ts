import "server-only"
import { storeGet } from "@/shop/api/client"
import { listAllBundles } from "@/shop/bundles/bundles"
import { listMenuCollections } from "@/shop/catalogue/collections"
import { cachedRead } from "./cachedRead"
import type { MenuCollection, OnOffer } from "./offers"

// What the offer row (offers.ts) may link to: is there a ranking, is a pack on offer, which collections did the owner put in the
// menu. Every page shows the header, so each read is kept for a minute (cachedRead). A failed read hides only its own link and is
// logged; the fixed links (Deals, New arrivals) always show.

type Deps = {
  readPopular: () => Promise<string[]>
  readPacks: () => Promise<number>
  readCollections: () => Promise<MenuCollection[]>
  now: () => number
}

const logAs = (what: string) => (error: unknown) => console.error(`shop: ${what} could not be read for the offer row`, error)

export function createOnOfferReader({ readPopular, readPacks, readCollections, now }: Deps): () => Promise<OnOffer> {
  const popular = cachedRead(async () => (await readPopular()).length > 0, false, now, logAs("the popular ranking"))
  const packs = cachedRead(async () => (await readPacks()) > 0, false, now, logAs("the value packs"))
  const collections = cachedRead(readCollections, [], now, logAs("the menu collections"))
  return async () => {
    const [hasPopular, hasPacks, menu] = await Promise.all([popular(), packs(), collections()])
    return { popular: hasPopular, packs: hasPacks, collections: menu }
  }
}

/** The header's read: never throws. */
export const onOffer = createOnOfferReader({
  readPopular: async () => (await storeGet<{ product_ids: string[] }>("/store/kc/popular")).product_ids,
  readPacks: async () => (await listAllBundles()).length,
  readCollections: () => listMenuCollections(),
  now: Date.now,
})
