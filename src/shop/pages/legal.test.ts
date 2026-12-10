import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { readLegalPages } from "./legal"

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const post = (slug: string) => ({ id: `post_${slug}`, title: `Title of ${slug}`, slug })
const list = (slugs: string[], count = slugs.length) => answer({ posts: slugs.map(post), count, limit: 50, offset: 0 })

describe("readLegalPages", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks the blog list once, with the biggest page, and gives the legal slugs that are published in a fixed order", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => list(["about", "privacy", "news", "terms", "delivery-policy"]))
    expect(await readLegalPages({ fetchImpl })).toEqual(["terms", "privacy", "delivery-policy"])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const url = new URL(String(fetchImpl.mock.calls[0][0]))
    expect(url.pathname).toBe("/store/blog-posts")
    expect(url.searchParams.get("limit")).toBe("50")
  })

  it("is empty when none of the four is published", async () => {
    expect(await readLegalPages({ fetchImpl: async () => list(["about", "news"]) })).toEqual([])
    expect(await readLegalPages({ fetchImpl: async () => list([]) })).toEqual([])
  })

  it("reads the next page only while there are more posts and a legal page is still missing", async () => {
    const pages = [list(Array.from({ length: 50 }, (_, i) => `post-${i}`), 80), list(["returns", "terms"], 80)]
    const fetchImpl = vi.fn(async (..._args: unknown[]) => pages.shift()!)
    expect(await readLegalPages({ fetchImpl })).toEqual(["terms", "returns"])
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(new URL(String(fetchImpl.mock.calls[1][0])).searchParams.get("offset")).toBe("50")
  })

  it("stops early when all four have been found", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => list(["terms", "privacy", "returns", "delivery-policy"], 500))
    expect(await readLegalPages({ fetchImpl })).toEqual(["terms", "privacy", "returns", "delivery-policy"])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("never reads more than a few pages, even if the count lies", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => list(Array.from({ length: 50 }, (_, i) => `post-${i}`), 100000))
    expect(await readLegalPages({ fetchImpl })).toEqual([])
    expect(fetchImpl.mock.calls.length).toBeLessThanOrEqual(4)
  })

  it("is empty, and never throws, when the API fails or answers nonsense", async () => {
    expect(await readLegalPages({ fetchImpl: async () => answer({ message: "boom" }, 500) })).toEqual([])
    expect(await readLegalPages({ fetchImpl: async () => { throw new Error("down") } })).toEqual([])
    expect(await readLegalPages({ fetchImpl: async () => answer({}) })).toEqual([])
    expect(await readLegalPages({ fetchImpl: async () => answer({ posts: "no" }) })).toEqual([])
    vi.stubEnv("PUBLISHABLE_KEY", "")
    expect(await readLegalPages({ fetchImpl: async () => list(["terms"]) })).toEqual([])
  })
})
