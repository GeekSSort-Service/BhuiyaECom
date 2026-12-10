import { describe, expect, it, vi } from "vitest"
import type { CategoryNode } from "@/shop/catalogue/categories"
import type { ShopProfile } from "@/shop/info/contact"
import { createFooterReader, FOOTER_CATEGORIES } from "./data"

const category = (n: number): CategoryNode => ({ id: `c${n}`, name: `Category ${n}`, handle: `category-${n}`, children: [{ id: `k${n}`, name: "Child", handle: `child-${n}` }] })
const profile: ShopProfile = { contact: { email: "help@shop.example" }, socials: [], tagline: "" }
const empty: ShopProfile = { contact: null, socials: [], tagline: "" }

function reader(over: Partial<Parameters<typeof createFooterReader>[0]> = {}) {
  let clock = 0
  const deps = {
    readCategories: vi.fn(async () => [1, 2, 3, 4, 5, 6, 7, 8].map(category)),
    readProfile: vi.fn(async () => profile),
    now: () => clock,
    ...over,
  }
  return { read: createFooterReader(deps), deps, wait: (ms: number) => (clock += ms) }
}

describe("footer data", () => {
  it("gives the first top-level categories in the owner's order (no children) and the shop's profile", async () => {
    const { read } = reader()
    const data = await read()
    expect(data.categories).toHaveLength(FOOTER_CATEGORIES)
    expect(data.categories[0]).toEqual({ id: "c1", name: "Category 1", handle: "category-1" })
    expect(data.profile).toEqual(profile)
  })

  it("asks the API at most once a minute, then again", async () => {
    const { read, deps, wait } = reader()
    await read()
    wait(59_000)
    await read()
    expect(deps.readCategories).toHaveBeenCalledTimes(1)
    expect(deps.readProfile).toHaveBeenCalledTimes(1)
    wait(2_000)
    await read()
    expect(deps.readCategories).toHaveBeenCalledTimes(2)
    expect(deps.readProfile).toHaveBeenCalledTimes(2)
  })

  it("never throws: a failed part is empty, the other part still shows", async () => {
    const { read } = reader({ readCategories: vi.fn(async () => Promise.reject(new Error("down"))) })
    expect(await read()).toEqual({ categories: [], profile })
    const other = reader({ readProfile: vi.fn(async () => Promise.reject(new Error("down"))) })
    const data = await other.read()
    expect(data.profile).toEqual(empty)
    expect(data.categories).toHaveLength(FOOTER_CATEGORIES)
  })

  it("does not keep a failure: the next visitor asks again", async () => {
    const readProfile = vi.fn<() => Promise<ShopProfile>>().mockRejectedValueOnce(new Error("down")).mockResolvedValue(profile)
    const { read } = reader({ readProfile })
    expect((await read()).profile).toEqual(empty)
    expect((await read()).profile).toEqual(profile)
    expect(readProfile).toHaveBeenCalledTimes(2)
  })
})
