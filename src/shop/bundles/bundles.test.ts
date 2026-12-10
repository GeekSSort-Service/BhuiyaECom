import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { listBundles } from "./bundles"

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const line = { product_id: "prod_1", variant_id: "variant_1", quantity: 1, title: "Rice", variant_title: "5 kg", handle: "rice", thumbnail: null, unit_price: 10, bundle_unit_price: 9, in_stock: true }
const bundle = { id: "bnd_1", title: "Pack", handle: "pack", description: null, image: null, badge: null, theme: "gold", discount_type: "percent", discount_value: 10, lines: [line], original_total: 10, bundle_total: 9, saving: 1, saving_percent: 10, available: true }

describe("listBundles", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks for the bundles that hold this product and maps them", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ bundles: [bundle] }))
    const found = await listBundles("prod_1", { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/bundles?product_id=prod_1")
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ id: "bnd_1", totalMinor: 900 })
  })

  it("gives none, and logs, when they cannot be read: a bundle is an extra, the page must still open", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const fetchImpl = vi.fn().mockResolvedValue(answer({ message: "down" }, 503))
    expect(await listBundles("prod_1", { fetchImpl })).toEqual([])
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})
