import "server-only"
import { storeGet, type StoreCall } from "@/shop/api/client"
import { StoreApiError } from "@/shop/api/errors"

// Pages the owner writes (About, Terms, Privacy...) in the admin's Blog editor, read from GET /store/blog-posts/{slug}: only a
// published post whose date has come is served, anything else is a 404 and so no page. `content` is HTML that the server has
// already cleaned to an allow-list (spec: server/openapi/store-phase1.yaml, getBlogPost); it is passed on as it is.

type StoreBlogPost = { slug: string; title: string; content: string; created_at?: string | null; updated_at?: string | null }

export type OwnerPage = {
  slug: string
  title: string
  /** ISO time of the last change (or of creation), when the server gives one. */
  updatedAt: string | null
  /** The body, as sanitized HTML from our own server. Render it only through OwnerPageView. */
  html: string
}

// lower-case words and hyphens, like the admin makes them: anything else cannot be one of these pages, so the API is not asked
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export async function findPage(slug: string, call: StoreCall = {}): Promise<OwnerPage | null> {
  if (!SLUG.test(slug)) return null
  try {
    const { post } = await storeGet<{ post: StoreBlogPost }>(`/store/blog-posts/${encodeURIComponent(slug)}`, call)
    return { slug: post.slug, title: post.title, updatedAt: post.updated_at ?? post.created_at ?? null, html: post.content }
  } catch (error) {
    if (error instanceof StoreApiError && error.status === 404) return null
    throw error
  }
}
