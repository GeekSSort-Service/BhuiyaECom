import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { findProduct, listProducts } from "./products"

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe("listProducts", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks for one page and gives cards and the real total", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(
      answer({
        count: 30,
        products: [{ id: "prod_1", handle: "a", title: "A", thumbnail: null, images: [], variants: [{ id: "v", title: "v", manage_inventory: false, allow_backorder: false, calculated_price: { calculated_amount: 3, original_amount: 3, currency_code: "xyz", calculated_price: { price_list_type: null } } }] }],
      }),
    )
    const page = await listProducts({ limit: 24, offset: 24 }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/products?limit=24&offset=24")
    expect(page.total).toBe(30)
    expect(page.products).toHaveLength(1)
    expect(page.products[0]).toMatchObject({ handle: "a", priceMinor: 300 })
  })

  it("asks for an order when one is given, and for none by default", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => answer({ count: 0, products: [] })) // a fresh answer per call: a body can be read once
    await listProducts({ limit: 24, offset: 0, order: "-price" }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("&order=-price")
    await listProducts({ limit: 24, offset: 0 }, { fetchImpl })
    expect(fetchImpl.mock.calls[1][0]).not.toContain("order=")
  })

  it("asks for only what is in stock and on sale when asked", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => answer({ count: 0, products: [] }))
    await listProducts({ limit: 24, offset: 0, inStock: true, onSale: true }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("&in_stock=true&on_sale=true")
    await listProducts({ limit: 24, offset: 0, inStock: false }, { fetchImpl })
    expect(fetchImpl.mock.calls[1][0]).not.toContain("in_stock")
  })

  it("passes the search words on, encoded", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ count: 0, products: [] }))
    await listProducts({ limit: 24, offset: 0, q: "rice & dal" }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("&q=rice%20%26%20dal")
  })

  it("filters by one category when asked", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ count: 0, products: [] }))
    await listProducts({ limit: 12, offset: 0, categoryId: "pcat_abc" }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("&category_id[]=pcat_abc")
  })

  it("filters by several categories at once (a department and its sub-categories)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ count: 0, products: [] }))
    await listProducts({ limit: 12, offset: 0, categoryId: ["pcat_dept", "pcat_sub"] }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("&category_id[]=pcat_dept&category_id[]=pcat_sub")
  })

  it("sends no q when there is no search", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ count: 0, products: [] }))
    await listProducts({ limit: 24, offset: 0 }, { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).not.toContain("q=")
  })

  it("fails when the catalogue cannot be read, so the page shows an error and never an empty shop", async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => answer({ message: "An unknown error occurred." }, 500))
    await expect(listProducts({ limit: 24, offset: 0 }, { fetchImpl })).rejects.toMatchObject({ kind: "unavailable" })
  })
})

describe("findProduct", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())
  const product = { id: "prod_1", handle: "rice", title: "Rice", thumbnail: null, images: [], variants: [{ id: "v", title: "v", manage_inventory: false, allow_backorder: false, calculated_price: { calculated_amount: 3, original_amount: 3, currency_code: "xyz", calculated_price: { price_list_type: null } } }] }

  it("asks for exactly that handle, encoded, and gives the product's detail", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ count: 1, products: [{ ...product, handle: "fresh milk&x" }] }))
    const found = await findProduct("fresh milk&x", { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("handle=fresh%20milk%26x")
    expect(found).toMatchObject({ handle: "fresh milk&x", title: "Rice" })
  })

  it("gives null when there is no such product, and ignores a different one the server might send", async () => {
    expect(await findProduct("nope", { fetchImpl: vi.fn().mockResolvedValue(answer({ count: 0, products: [] })) })).toBeNull()
    expect(await findProduct("other", { fetchImpl: vi.fn().mockResolvedValue(answer({ count: 1, products: [product] })) })).toBeNull()
  })
})
