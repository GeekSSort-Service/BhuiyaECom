import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { buildCategoryTree, findCategory, listCategories } from "./categories"
import type { StoreCategory } from "./types"

const ref = (id: string, name: string, rank = 0) => ({ id, name, handle: name.toLowerCase().replace(/ /g, "-"), rank })
const cat = (id: string, name: string, over: Partial<StoreCategory> = {}): StoreCategory => ({ ...ref(id, name), parent_category_id: null, category_children: [], ...over })

describe("buildCategoryTree", () => {
  it("keeps the top level only, in the owner's order, then by name", () => {
    const tree = buildCategoryTree([cat("c", "Tea", { rank: 2 }), cat("a", "Food", { rank: 1 }), cat("b", "Baby", { rank: 1 }), cat("x", "Rice", { parent_category_id: "a", rank: 0 })])
    expect(tree.map((n) => n.name)).toEqual(["Baby", "Food", "Tea"])
  })

  it("lists each top-level category's children, in the owner's order", () => {
    const tree = buildCategoryTree([cat("a", "Food", { category_children: [ref("r", "Rice", 2), ref("p", "Pulses", 1)] })])
    expect(tree[0].children.map((c) => c.name)).toEqual(["Pulses", "Rice"])
    expect(tree[0].children[0]).toMatchObject({ id: "p", handle: "pulses" })
  })

  it("copes with no categories, and with children that are missing", () => {
    expect(buildCategoryTree([])).toEqual([])
    expect(buildCategoryTree([{ ...cat("a", "Food"), category_children: undefined as never }])[0].children).toEqual([])
  })
})

describe("listCategories", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())

  it("reads the active categories and gives the tree", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ product_categories: [cat("a", "Food")] })))
    expect(await listCategories({ fetchImpl })).toEqual([{ id: "a", name: "Food", handle: "food", children: [] }])
    expect(fetchImpl.mock.calls[0][0]).toContain("/store/product-categories")
  })

  it("fails when the categories cannot be read (the caller decides what to show)", async () => {
    const fetchImpl = vi.fn().mockImplementation(async () => new Response("{}", { status: 503 }))
    await expect(listCategories({ fetchImpl })).rejects.toMatchObject({ kind: "unavailable" })
  })
})

describe("findCategory", () => {
  beforeEach(() => vi.stubEnv("PUBLISHABLE_KEY", "pk_test"))
  afterEach(() => vi.unstubAllEnvs())
  const reply = (list: StoreCategory[]) => vi.fn().mockImplementation(async () => new Response(JSON.stringify({ product_categories: list })))

  it("finds a top-level category by its handle, with its children", async () => {
    const fetchImpl = reply([cat("a", "Food", { category_children: [ref("r", "Rice")] })])
    expect(await findCategory("food", { fetchImpl })).toEqual({ id: "a", name: "Food", handle: "food", children: [{ id: "r", name: "Rice", handle: "rice" }] })
  })

  it("finds a child category too (the API lists children inside their parent)", async () => {
    const fetchImpl = reply([cat("a", "Food", { category_children: [ref("r", "Rice")] })])
    expect(await findCategory("rice", { fetchImpl })).toEqual({ id: "r", name: "Rice", handle: "rice", children: [] })
  })

  it("gives null for a handle nobody has", async () => {
    expect(await findCategory("nope", { fetchImpl: reply([cat("a", "Food")]) })).toBeNull()
  })
})
