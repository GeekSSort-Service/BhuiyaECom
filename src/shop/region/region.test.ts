import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { getRegion } from "./region"

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe("getRegion", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test_key"))
  afterEach(() => vi.unstubAllEnvs())

  it("reads the shop's region and currency from the API, nothing is built in", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ regions: [{ id: "reg_x", name: "Somewhere", currency_code: "xyz", countries: [{ iso_2: "zz" }] }], count: 1 }))
    expect(await getRegion({ fetchImpl })).toEqual({ id: "reg_x", name: "Somewhere", currencyCode: "xyz" })
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/regions")
  })

  it("fails loudly when the API names no region, instead of guessing one", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ regions: [], count: 0 }))
    await expect(getRegion({ fetchImpl })).rejects.toMatchObject({ kind: "unavailable" })
  })
})
