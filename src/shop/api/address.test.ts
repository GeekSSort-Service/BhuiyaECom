import { beforeEach, describe, expect, it, vi } from "vitest"

const incoming = vi.fn()
vi.mock("next/headers", () => ({ headers: async () => new Headers(incoming()) }))
import { shopperAddress } from "./address"

// nginx sets x-forwarded-for to the visitor's address; the server trusts it only from this app's private network address.
describe("shopperAddress", () => {
  beforeEach(() => incoming.mockReset())

  it("reads the visitor's address from x-forwarded-for", async () => {
    incoming.mockReturnValue({ "x-forwarded-for": "203.0.113.7" })
    expect(await shopperAddress()).toBe("203.0.113.7")
  })

  it("takes the first address when there is a chain", async () => {
    incoming.mockReturnValue({ "x-forwarded-for": "203.0.113.7, 10.0.0.2" })
    expect(await shopperAddress()).toBe("203.0.113.7")
  })

  it("falls back to x-real-ip, and understands an IPv6 address", async () => {
    incoming.mockReturnValue({ "x-real-ip": "2001:db8::1" })
    expect(await shopperAddress()).toBe("2001:db8::1")
  })

  it("knows nothing when no header is there, and ignores anything that is not an address", async () => {
    incoming.mockReturnValue({})
    expect(await shopperAddress()).toBeUndefined()
    // (a newline cannot even be put in a header: the platform refuses it before this code sees it)
    incoming.mockReturnValue({ "x-forwarded-for": "203.0.113.7; DROP TABLE orders" })
    expect(await shopperAddress()).toBeUndefined()
    incoming.mockReturnValue({ "x-forwarded-for": "not an address" })
    expect(await shopperAddress()).toBeUndefined()
  })
})
