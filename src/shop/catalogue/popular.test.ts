import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { listPopular, POPULAR_LIMIT } from "./popular"

const answer = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })
const product = (id: string) => ({ id, handle: id, title: id, thumbnail: null, images: [], variants: [{ id: `v-${id}`, title: "v", manage_inventory: false, allow_backorder: false, calculated_price: { calculated_amount: 3, original_amount: 3, currency_code: "xyz", calculated_price: { price_list_type: null } } }] })

describe("listPopular", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks no more when the server ranks nothing", async () => {
    const fetchImpl = vi.fn(async (..._a: unknown[]) => answer({ product_ids: [] }))
    expect(await listPopular({ fetchImpl })).toEqual([])
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/kc/popular")
  })

  it("reads the ranked products by id and keeps the ranking's order (the product list comes back newest first)", async () => {
    const fetchImpl = vi
      .fn(async (..._a: unknown[]) => answer({}))
      .mockResolvedValueOnce(answer({ product_ids: ["prod_b", "prod_a", "prod_gone"] }))
      .mockResolvedValueOnce(answer({ count: 2, products: [product("prod_a"), product("prod_b")] }))
    const cards = await listPopular({ fetchImpl })
    expect(String(fetchImpl.mock.calls[1][0])).toContain(`limit=3&offset=0&id[]=prod_b&id[]=prod_a&id[]=prod_gone`)
    expect(cards.map((c) => c.id)).toEqual(["prod_b", "prod_a"])
  })

  it(`shows the first ${POPULAR_LIMIT} of a long ranking`, async () => {
    const ids = Array.from({ length: POPULAR_LIMIT + 5 }, (_, i) => `prod_${i}`)
    const fetchImpl = vi
      .fn(async (..._a: unknown[]) => answer({}))
      .mockResolvedValueOnce(answer({ product_ids: ids }))
      .mockResolvedValueOnce(answer({ count: 0, products: [] }))
    await listPopular({ fetchImpl })
    expect(String(fetchImpl.mock.calls[1][0]).match(/id\[\]=/g)).toHaveLength(POPULAR_LIMIT)
  })
})
