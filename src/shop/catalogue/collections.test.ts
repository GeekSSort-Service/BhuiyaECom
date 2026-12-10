import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { findBrand, findCollection, listCollectionProducts, listMenuCollections } from "./collections"

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const rice = { id: "pcol_1", title: "Pantry staples", handle: "pantry staples&x", description: "Rice, flour and oil." }

describe.each([
  ["findCollection", findCollection],
  ["findBrand", findBrand],
])("%s", (_name, find) => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks for exactly that handle, encoded, and gives its title and description", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ collections: [rice], count: 1, offset: 0, limit: 1 }))
    const found = await find("pantry staples&x", { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/collections?handle=pantry%20staples%26x&limit=1")
    expect(found).toEqual({ id: "pcol_1", title: "Pantry staples", handle: "pantry staples&x", description: "Rice, flour and oil." })
  })

  it("gives no description when the server has none or an empty one", async () => {
    const fetchImpl = vi.fn(async () => answer({ collections: [{ id: "pcol_2", title: "Tea", handle: "tea", description: "  " }], count: 1 }))
    expect(await find("tea", { fetchImpl })).toMatchObject({ description: null })
    fetchImpl.mockImplementation(async () => answer({ collections: [{ id: "pcol_2", title: "Tea", handle: "tea" }], count: 1 }))
    expect(await find("tea", { fetchImpl })).toMatchObject({ description: null })
  })

  it("gives null when there is none (the Phase 1 stub), and ignores a different one the server might send", async () => {
    expect(await find("nope", { fetchImpl: vi.fn().mockResolvedValue(answer({ collections: [], count: 0, offset: 0, limit: 100 })) })).toBeNull()
    expect(await find("other", { fetchImpl: vi.fn().mockResolvedValue(answer({ collections: [rice], count: 1 })) })).toBeNull()
  })

  it("fails when the server cannot answer, so the page shows an error and not a 404", async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => answer({ message: "down" }, 500))
    await expect(find("tea", { fetchImpl })).rejects.toMatchObject({ kind: "unavailable" })
  })
})

describe("listCollectionProducts", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())
  const product = { id: "prod_1", handle: "a", title: "A", thumbnail: null, images: [], variants: [{ id: "v", title: "v", manage_inventory: false, allow_backorder: false, calculated_price: { calculated_amount: 3, original_amount: 3, currency_code: "xyz", calculated_price: { price_list_type: null } } }] }

  it("asks for one page of that collection and gives cards and the real total", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ count: 30, products: [product] }))
    const page = await listCollectionProducts({ collectionId: "pcol 1", limit: 24, offset: 24 }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/products?limit=24&offset=24&collection_id[]=pcol%201")
    expect(page.total).toBe(30)
    expect(page.products[0]).toMatchObject({ handle: "a", priceMinor: 300 })
  })

  it("passes the order and the filters on only when asked", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => answer({ count: 0, products: [] }))
    await listCollectionProducts({ collectionId: "c", limit: 24, offset: 0, order: "-price", inStock: true, onSale: true }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("&order=-price&in_stock=true&on_sale=true")
    await listCollectionProducts({ collectionId: "c", limit: 24, offset: 0 }, { fetchImpl })
    expect(fetchImpl.mock.calls[1][0]).not.toMatch(/order=|in_stock|on_sale/)
  })
})

describe("listMenuCollections", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("keeps only the collections the owner put in the menu, in the server's order, as title and handle", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      answer({
        collections: [
          { id: "pcol_1", handle: "winter", title: "Winter Essentials", description: null, metadata: { in_menu: true } },
          { id: "pcol_2", handle: "hidden", title: "Hidden", description: null, metadata: { in_menu: false } },
          { id: "pcol_3", handle: "plain", title: "No metadata", description: null },
          { id: "pcol_4", handle: "save", title: "Buy & Save More", description: null, metadata: { in_menu: true } },
        ],
        count: 4, offset: 0, limit: 100,
      }),
    )
    expect(await listMenuCollections({ fetchImpl })).toEqual([
      { title: "Winter Essentials", handle: "winter" },
      { title: "Buy & Save More", handle: "save" },
    ])
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/collections?limit=100")
  })

  it("lets a failed read through, for the caller to decide", async () => {
    await expect(listMenuCollections({ fetchImpl: vi.fn().mockResolvedValue(answer({ message: "down" }, 503)) })).rejects.toThrow()
  })
})
