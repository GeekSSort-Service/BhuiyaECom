import { describe, expect, it, vi } from "vitest"
import { createTrackService } from "./track-service"

vi.mock("server-only", () => ({}))
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const found = { order: { display_id: 7, name: "Mere", city: "Lae", total: 10, currency_code: "pgk", cancelled: false, steps: [], courier: null, items: [] } }
const query = { orderNumber: "7", phone: "7000 0000" }

describe("track service", () => {
  it("asks the store API with the shopper's address and answers found", async () => {
    vi.stubEnv("PUBLISHABLE_KEY", "pk")
    const fetchImpl = vi.fn(async (..._a: unknown[]) => answer(found))
    const result = await createTrackService({ clientIp: "203.0.113.9", fetchImpl }).track(query)
    expect(result).toMatchObject({ kind: "found", order: { number: "7", totalMinor: 1000 } })
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toContain("/store/kc/track")
    expect(JSON.parse(String(init.body))).toEqual({ order: "7", phone: "+67570000000" })
    expect((init.headers as Record<string, string>)["x-forwarded-for"]).toBe("203.0.113.9")
  })

  it("says not found for a 404, and rate limited for a 429", async () => {
    vi.stubEnv("PUBLISHABLE_KEY", "pk")
    expect(await createTrackService({ fetchImpl: async () => answer({ message: "No order" }, 404) }).track(query)).toEqual({ kind: "notFound" })
    expect(await createTrackService({ fetchImpl: async () => answer({}, 429) }).track(query)).toEqual({ kind: "rateLimited" })
  })

  it("does not call the API for a number or phone that cannot be right (it counts as not found)", async () => {
    const fetchImpl = vi.fn()
    expect(await createTrackService({ fetchImpl }).track({ orderNumber: "x", phone: "1" })).toEqual({ kind: "notFound" })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("is an error when the API is down", async () => {
    vi.stubEnv("PUBLISHABLE_KEY", "pk")
    expect(await createTrackService({ fetchImpl: async () => answer({}, 503) }).track(query)).toEqual({ kind: "error" })
  })
})
