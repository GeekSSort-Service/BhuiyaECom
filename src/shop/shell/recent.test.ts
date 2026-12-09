import { beforeEach, describe, expect, it } from "vitest"
import { MAX_RECENT, RECENT_KEY, clearRecent, readRecent, recordRecent, toRecent, type RecentItem } from "./recent"

/** A Storage in memory, or one that throws like a browser with storage blocked. */
function memory(seed: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(seed))
  return {
    get length() {
      return data.size
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => void data.set(k, String(v)),
  }
}
const blocked: Storage = {
  length: 0,
  clear: () => {},
  key: () => null,
  getItem: () => {
    throw new DOMException("blocked", "SecurityError")
  },
  setItem: () => {
    throw new DOMException("full", "QuotaExceededError")
  },
  removeItem: () => {},
}

const item = (n: number, over: Partial<RecentItem> = {}): RecentItem => ({
  handle: `p-${n}`, title: `Product ${n}`, imageUrl: null, priceMinor: 100 * n, wasMinor: null, currencyCode: "pgk", fromPrice: false, ...over,
})

describe("recently viewed store", () => {
  let store: Storage
  beforeEach(() => {
    store = memory()
  })

  it("starts empty", () => {
    expect(readRecent(store)).toEqual([])
  })

  it("keeps the newest first", () => {
    recordRecent(item(1), store)
    recordRecent(item(2), store)
    expect(readRecent(store).map((i) => i.handle)).toEqual(["p-2", "p-1"])
  })

  it("moves a product seen again to the front instead of listing it twice", () => {
    recordRecent(item(1), store)
    recordRecent(item(2), store)
    recordRecent(item(1, { priceMinor: 999 }), store)
    expect(readRecent(store).map((i) => [i.handle, i.priceMinor])).toEqual([["p-1", 999], ["p-2", 200]])
  })

  it(`keeps at most ${MAX_RECENT}, dropping the oldest`, () => {
    for (let n = 1; n <= MAX_RECENT + 3; n++) recordRecent(item(n), store)
    const handles = readRecent(store).map((i) => i.handle)
    expect(handles).toHaveLength(MAX_RECENT)
    expect(handles[0]).toBe(`p-${MAX_RECENT + 3}`)
    expect(handles).not.toContain("p-1")
  })

  it("stores only the product's handle, title, price and picture under its own key (nothing personal)", () => {
    const card = { id: "prod_1", handle: "rice", title: "Rice", imageUrl: "/r.png", priceMinor: 500, wasMinor: 600, currencyCode: "pgk", fromPrice: true, soldOut: false, variantId: "v1" }
    recordRecent(toRecent(card), store)
    expect(Object.keys(JSON.parse(store.getItem(RECENT_KEY) ?? "[]")[0]).sort()).toEqual(["currencyCode", "fromPrice", "handle", "imageUrl", "priceMinor", "title", "wasMinor"])
    expect(RECENT_KEY).toBe("bx_recent")
  })

  it("reads broken or foreign data as empty, and skips entries of the wrong shape", () => {
    expect(readRecent(memory({ [RECENT_KEY]: "{not json" }))).toEqual([])
    expect(readRecent(memory({ [RECENT_KEY]: '{"a":1}' }))).toEqual([])
    const mixed = JSON.stringify([item(1), { handle: 5 }, null, "x", item(2, { priceMinor: Number.NaN })])
    expect(readRecent(memory({ [RECENT_KEY]: mixed })).map((i) => i.handle)).toEqual(["p-1"])
  })

  it("works quietly when the browser blocks storage", () => {
    expect(readRecent(blocked)).toEqual([])
    expect(() => recordRecent(item(1), blocked)).not.toThrow()
    expect(() => clearRecent(blocked)).not.toThrow()
  })

  it("is empty on the server, where there is no storage", () => {
    expect(readRecent(null)).toEqual([])
    expect(() => recordRecent(item(1), null)).not.toThrow()
  })

  it("can be cleared by the shopper", () => {
    recordRecent(item(1), store)
    clearRecent(store)
    expect(readRecent(store)).toEqual([])
  })
})
