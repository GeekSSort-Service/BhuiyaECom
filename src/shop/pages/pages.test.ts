import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { findPage } from "./pages"

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const stored = {
  post: {
    id: "post_1",
    slug: "about",
    title: "About us",
    content: "<p>First paragraph.</p><h2>Our shop</h2><p>One more.</p>",
    status: "published",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
  },
}

describe("findPage", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks the store API for the blog post with that slug", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => answer(stored))
    await findPage("about", { fetchImpl })
    expect(String(fetchImpl.mock.calls[0][0])).toMatch(/\/store\/blog-posts\/about$/)
  })

  it("gives the title, the date and the server's sanitized HTML", async () => {
    const page = await findPage("about", { fetchImpl: async () => answer(stored) })
    expect(page).toEqual({
      slug: "about",
      title: "About us",
      updatedAt: "2026-12-01T00:00:00Z",
      html: "<p>First paragraph.</p><h2>Our shop</h2><p>One more.</p>",
    })
  })

  it("falls back to the creation date, or none", async () => {
    const without = (post: object) => ({ post: { ...stored.post, ...post } })
    expect((await findPage("about", { fetchImpl: async () => answer(without({ updated_at: null })) }))?.updatedAt).toBe("2026-11-01T00:00:00Z")
    expect((await findPage("about", { fetchImpl: async () => answer(without({ updated_at: null, created_at: undefined })) }))?.updatedAt).toBeNull()
  })

  it("is null when the API has no such post, or it is not published", async () => {
    expect(await findPage("nope", { fetchImpl: async () => answer({ type: "not_found", message: "Post not found" }, 404) })).toBeNull()
  })

  it("does not ask for a slug that cannot be a page", async () => {
    const fetchImpl = vi.fn(async () => answer(stored))
    expect(await findPage("../admin", { fetchImpl })).toBeNull()
    expect(await findPage("About Us", { fetchImpl })).toBeNull()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("encodes the slug in the address", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => answer(stored))
    await findPage("terms-of-sale", { fetchImpl })
    expect(String(fetchImpl.mock.calls[0][0])).toMatch(/\/store\/blog-posts\/terms-of-sale$/)
  })

  it("lets any other failure through, so the error page shows", async () => {
    await expect(findPage("about", { fetchImpl: async () => answer({ message: "boom" }, 500) })).rejects.toThrow()
  })
})
