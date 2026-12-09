import { beforeEach, describe, expect, it, vi } from "vitest"

const svc = vi.hoisted(() => ({ result: (async () => ({ ok: true, bag: { count: 3, totalMinor: 1500, currencyCode: "xyz", lines: [{}] } })) as () => Promise<unknown> }))
vi.mock("@/shop/bag/service", () => ({ bagService: () => ({ read: () => svc.result() }) }))

import { GET } from "./route"

describe("GET /bag/state (the header's count)", () => {
  beforeEach(() => {
    svc.result = async () => ({ ok: true, bag: { count: 3, totalMinor: 1500, currencyCode: "xyz", lines: [{}] } })
  })

  it("gives only what the header needs, and never caches it", async () => {
    const response = await GET()
    expect(await response.json()).toEqual({ count: 3, totalMinor: 1500, currencyCode: "xyz" })
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("gives an empty bag, not an error, when the bag cannot be read: the header must not break the page", async () => {
    svc.result = async () => ({ ok: false, error: "unavailable", message: "x" })
    const response = await GET()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ count: 0, totalMinor: 0, currencyCode: "" })
  })
})
