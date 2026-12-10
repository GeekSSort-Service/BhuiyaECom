import { describe, expect, it, vi } from "vitest"
import { createOnOfferReader } from "./onOffer"

const reader = (over: Partial<Parameters<typeof createOnOfferReader>[0]> = {}) =>
  createOnOfferReader({ readPopular: async () => [], readPacks: async () => 0, readCollections: async () => [], now: () => 0, ...over })

describe("onOffer", () => {
  it("says popular only when the server ranks something, packs only when a pack is on offer", async () => {
    expect(await reader()()).toEqual({ popular: false, packs: false, collections: [] })
    expect(await reader({ readPopular: async () => ["prod_1"], readPacks: async () => 2 })()).toEqual({ popular: true, packs: true, collections: [] })
  })

  it("shows neither link when its read fails (a link to a page that cannot show anything is worse than none), and logs it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    const read = reader({ readPopular: async () => { throw new Error("down") }, readPacks: async () => { throw new Error("down") }, readCollections: async () => { throw new Error("down") } })
    expect(await read()).toEqual({ popular: false, packs: false, collections: [] })
    expect(log).toHaveBeenCalled()
    log.mockRestore()
  })

  it("passes the owner's menu collections on, in their order", async () => {
    const menu = [{ title: "Winter Essentials", handle: "winter" }]
    expect((await reader({ readCollections: async () => menu })()).collections).toEqual(menu)
  })

  it("asks the server at most once a minute: every page shows the header", async () => {
    let clock = 0
    const readPacks = vi.fn(async () => 1)
    const read = reader({ readPacks, now: () => clock })
    await read()
    clock = 59_000
    await read()
    expect(readPacks).toHaveBeenCalledTimes(1)
    clock = 61_000
    await read()
    expect(readPacks).toHaveBeenCalledTimes(2)
  })
})
