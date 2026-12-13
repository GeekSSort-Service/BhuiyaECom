import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"

// The shop's legal pages, which the owner writes as blog posts (see pages.ts). The footer links a page only when it is published,
// so the footer asks the blog list (GET /store/blog-posts: published posts whose date has come, without their text). The list
// cannot filter by slug, so the biggest page is read (50 posts) and the four known slugs are picked out of it: one request for
// any shop with up to 50 posts. A failed read is "no legal pages", never an error page.

/** The pages we link, in the order the footer shows them. The footer's own labels are in i18n (footer.legal.<slug>). */
export const LEGAL_SLUGS = ["terms", "privacy", "returns", "delivery-policy"] as const
export type LegalSlug = (typeof LEGAL_SLUGS)[number]

const PAGE_SIZE = 50
const MAX_REQUESTS = 4 // 200 posts; a shop with more posts than that and no legal page in the first 200 shows none
const CACHE_MS = 60_000

type BlogList = { posts?: unknown; count?: unknown }

async function read(call: StoreCall): Promise<LegalSlug[]> {
  const found = new Set<string>()
  for (let page = 0; page < MAX_REQUESTS; page++) {
    const offset = page * PAGE_SIZE
    const body = await storeGet<BlogList>(`/store/blog-posts?limit=${PAGE_SIZE}&offset=${offset}`, call)
    if (!Array.isArray(body.posts)) return []
    for (const post of body.posts) {
      const slug = (post as { slug?: unknown } | null)?.slug
      if (typeof slug === "string") found.add(slug)
    }
    const all = LEGAL_SLUGS.every((slug) => found.has(slug))
    const more = typeof body.count === "number" && body.count > offset + PAGE_SIZE && body.posts.length > 0
    if (all || !more) break
  }
  return LEGAL_SLUGS.filter((slug) => found.has(slug))
}

export async function readLegalPages(call: StoreCall = {}): Promise<LegalSlug[]> {
  try {
    return await read(call)
  } catch {
    return []
  }
}

// Every page of the shop shows the footer, so the layout reads through a short cache: one list request a minute for the whole
// server, not one per visitor. A failed read is not kept (a hiccup must not hide the links for a minute).
let cached: { at: number; slugs: LegalSlug[] } | null = null

export async function legalPagesForFooter(): Promise<LegalSlug[]> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.slugs
  try {
    const slugs = await read({})
    cached = { at: Date.now(), slugs }
    return slugs
  } catch {
    return []
  }
}
