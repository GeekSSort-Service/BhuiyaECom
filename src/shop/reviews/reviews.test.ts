import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { listReviews } from "./reviews"

const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

describe("listReviews", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("asks for the product's most helpful reviews and maps them", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ reviews: [], count: 0, summary: { average: 0, count: 0, histogram: { "1": 0, "2": 0, "3": 0, "4": 0, "5": 0 }, photos: 0 }, photos: [] }))
    const page = await listReviews("prod_1", { fetchImpl })
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/reviews?product_id=prod_1&sort=helpful&limit=6")
    expect(page?.total).toBe(0)
  })

  it("gives null and logs when they cannot be read, so the page leaves the section out instead of saying 'be the first'", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const fetchImpl = vi.fn().mockResolvedValue(answer({ message: "down" }, 503))
    const page = await listReviews("prod_1", { fetchImpl })
    expect(page).toBeNull()
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })
})
