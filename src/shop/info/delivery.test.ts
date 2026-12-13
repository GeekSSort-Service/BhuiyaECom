import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { feesForPages, readDeliveryFees } from "./delivery"

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe("readDeliveryFees", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks the store API and gives the fees in minor units (toea)", async () => {
    const fetchImpl = vi.fn(async (..._args: unknown[]) => answer({ delivery: { inside_fee: 10, outside_fee: 25.5, free_over: 200 } }))
    const fees = await readDeliveryFees({ fetchImpl, clientIp: "203.0.113.9" })
    expect(String(fetchImpl.mock.calls[0][0])).toMatch(/\/store\/kc\/delivery$/)
    expect(fees).toEqual({ insideMinor: 1000, outsideMinor: 2550, freeOverMinor: 20000 })
  })

  it("keeps a free zone as 0 and no free-delivery threshold as 0", async () => {
    const fees = await readDeliveryFees({ fetchImpl: async () => answer({ delivery: { inside_fee: 0, outside_fee: 25, free_over: 0 } }) })
    expect(fees).toEqual({ insideMinor: 0, outsideMinor: 2500, freeOverMinor: 0 })
  })

  it("is null, and never throws, when the API fails", async () => {
    expect(await readDeliveryFees({ fetchImpl: async () => answer({ message: "boom" }, 500) })).toBeNull()
    expect(await readDeliveryFees({ fetchImpl: async () => { throw new Error("down") } })).toBeNull()
    vi.stubEnv("PUBLISHABLE_KEY", "")
    expect(await readDeliveryFees({ fetchImpl: async () => answer({}) })).toBeNull()
  })

  it("is null for an answer that is not amounts", async () => {
    expect(await readDeliveryFees({ fetchImpl: async () => answer({ delivery: { inside_fee: "ten", outside_fee: 25, free_over: 0 } }) })).toBeNull()
    expect(await readDeliveryFees({ fetchImpl: async () => answer({}) })).toBeNull()
  })
})

describe("feesForPages (the bag panel on every page)", () => {
  const fees = { insideMinor: 750, outsideMinor: 1500, freeOverMinor: 0 }

  it("reads once a minute for the whole server, not once per visitor", async () => {
    let clock = 0
    const read = vi.fn(async () => fees)
    const get = feesForPages(read, () => clock)
    expect(await get()).toEqual(fees)
    clock = 59_000
    await get()
    expect(read).toHaveBeenCalledTimes(1)
    clock = 61_000
    await get()
    expect(read).toHaveBeenCalledTimes(2)
  })

  it("does not keep a failed read (a hiccup must not hide the fees for a minute)", async () => {
    const read = vi.fn<() => Promise<typeof fees | null>>().mockResolvedValueOnce(null).mockResolvedValueOnce(fees)
    const get = feesForPages(read, () => 0)
    expect(await get()).toBeNull()
    expect(await get()).toEqual(fees)
  })
})
