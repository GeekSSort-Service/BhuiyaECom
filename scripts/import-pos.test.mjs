// The POS import's pure rules. Every row here is invented: no real product data goes into this public repo.
import { describe, expect, it } from "vitest"
import { diffImport, parseCsv, planImport, regroupRemovals, toCsv } from "./import-pos-plan.mjs"

const row = (over = {}) => ({
  Department: "Drinks",
  "Sub-category": "Water",
  "Web Product Name": "Test Water",
  Size: "1L",
  Pack: "Single",
  SKU: "T-1",
  Barcode: "90000001",
  "Retail Price": "2.50",
  Qty: "5",
  Visible: "yes",
  Note: "",
  ...over,
})
const plan = (...rows) => planImport(rows)
const only = (...rows) => plan(...rows).products[0]

describe("reading the file", () => {
  it("keeps commas, quotes and line breaks that are inside quotes, and drops the byte order mark", () => {
    const text = '﻿Name,Note\r\n"Rice, long","say ""hi""\nagain"\r\nPlain,\r\n'
    expect(parseCsv(text)).toEqual([
      { Name: "Rice, long", Note: 'say "hi"\nagain' },
      { Name: "Plain", Note: "" },
    ])
  })
})

describe("a row becomes a product", () => {
  it("takes the web name, sub-category, SKU, barcode, price in toea and stock, and nothing else", () => {
    expect(only(row({ "Cost Price": "1.00", Brand: "A Supplier" }))).toEqual({
      title: "Test Water",
      category: "water",
      status: "published",
      visible: true,
      variants: [{ title: "1L", sku: "T-1", barcode: "90000001", price_paisa: 250, stock: 5 }],
    })
  })

  it.each([["0.29", 29], ["5.9", 590], ["1200", 120000], ["", 0]])("reads the price %j as %i toea", (price, toea) => {
    expect(only(row({ "Retail Price": price })).variants[0].price_paisa).toBe(toea)
  })

  it("leaves out a row whose price or count cannot be read", () => {
    const made = plan(row({ "Retail Price": "about 5" }), row({ SKU: "T-2", Qty: "many" }))
    expect(made.products).toEqual([])
    expect(made.skipped).toEqual({ "unreadable price or count": 2 })
  })

  it.each(["-12", "", "0"])("counts the stock %j as none and keeps the product hidden", (qty) => {
    const product = only(row({ Qty: qty }))
    expect(product.variants[0].stock).toBe(0)
    expect(product.status).toBe("draft")
  })

  it("keeps a product without a price hidden", () => {
    expect(only(row({ "Retail Price": "0.00" })).status).toBe("draft")
  })

  it("keeps a row the file marks not visible hidden", () => {
    expect(only(row({ Visible: "no" }))).toMatchObject({ status: "draft", visible: false })
  })

  it("never imports held items, till items or unsorted rows, and says how many", () => {
    const made = plan(
      row({ Department: "Held back - owner decision", "Sub-category": "Tobacco" }),
      row({ Department: "Not for website", "Sub-category": "Till items (not products)", SKU: "T-2" }),
      row({ Department: "Unsorted", "Sub-category": "To be sorted", SKU: "T-3" }),
      row({ Note: "owner/legal decision before listing", SKU: "T-4" }),
      row({ Note: "till item, not a product", SKU: "T-5" }),
    )
    expect(made.products).toEqual([])
    expect(made.skipped).toEqual({
      "Held back - owner decision": 1,
      "Not for website": 1,
      Unsorted: 1,
      "marked held or till item": 2,
    })
  })

  it("leaves out a sub-category that is not under that department in the shop's tree", () => {
    expect(plan(row({ "Sub-category": "Rice" })).skipped).toEqual({ "no such category": 1 })
  })
})

describe("sizes and packs", () => {
  const pack = (over) => row({ Pack: "Carton", SKU: "T-2", "Retail Price": "20.00", ...over })

  it("are variants of one product when each has its own size and pack, buyable and cheapest first", () => {
    const made = plan(pack({ Size: "1L" }), row({ Qty: "0" }), row({ SKU: "T-3", Size: "2L", "Retail Price": "4.00" }))
    expect(made.products).toHaveLength(1)
    expect(made.products[0].variants.map((v) => v.title)).toEqual(["2L", "1L, Carton", "1L"])
  })

  it("give a shared barcode to one variant only, the single first", () => {
    const [product] = plan(pack({ "Retail Price": "1.00" }), row()).products
    expect(product.variants.map((v) => [v.sku, v.barcode])).toEqual([["T-2", null], ["T-1", "90000001"]])
  })

  it.each(["JS", "50.5", ""])("drop the barcode %j", (barcode) => {
    expect(only(row({ Barcode: barcode })).variants[0].barcode).toBeNull()
  })

  it("give a repeated SKU a number, the same one on every run", () => {
    const made = plan(row(), row({ "Web Product Name": "Other Thing", Barcode: "" }))
    expect(made.products.map((p) => p.variants[0].sku)).toEqual(["T-1", "T-1-2"])
  })
})

describe("several rows with the same name, size and pack", () => {
  const kept = (...rows) => plan(...rows).products.flatMap((p) => p.variants.map((v) => [v.sku, v.stock]))

  it.each([
    ["the sellable one", [{ Qty: "0" }, { Qty: "2" }], ["B", 2]],
    ["then the one with a price", [{ "Retail Price": "0", Qty: "9" }, { Qty: "0" }], ["B", 0]],
    ["then the visible one", [{ Visible: "no", Qty: "9" }, { Qty: "0" }], ["B", 0]],
    ["then the one with the most stock", [{ Visible: "no", Qty: "1" }, { Visible: "no", Qty: "9" }], ["B", 9]],
    ["then the first in the file", [{}, {}], ["A", 5]],
  ])("keep %s, without adding up stock", (_, [first, second], expected) => {
    expect(kept(row({ SKU: "A", ...first }), row({ SKU: "B", ...second }))).toEqual([expected])
  })

  it("list the others with the SKU that was kept, and no cost", () => {
    const made = plan(row({ SKU: "A", "Cost Price": "1.00" }), row({ SKU: "B", Qty: "1" }))
    expect(made.dropped).toEqual([
      { Reason: "same name, size and pack", SKU: "B", "Kept SKU": "A", "Web Product Name": "Test Water", "Sub-category": "Water", Size: "1L", Pack: "Single", "Retail Price": "2.50", Qty: "1", Barcode: "90000001", Visible: "yes", Note: "" },
    ])
  })
})

describe("one product per name and sub-category", () => {
  const carton = (over) => row({ Pack: "Carton", SKU: "T-2", "Retail Price": "20.00", ...over })

  it("takes in a not-visible row with a price, with no stock", () => {
    const made = plan(row(), carton({ Visible: "no" }))
    expect(made.products).toHaveLength(1)
    expect(made.products[0]).toMatchObject({ status: "published", visible: true })
    expect(made.products[0].variants.map((v) => [v.sku, v.stock])).toEqual([["T-1", 5], ["T-2", 0]])
  })

  it("leaves a row without a price out of a product that has priced rows, and lists it", () => {
    const made = plan(row(), carton({ "Retail Price": "0", Visible: "no" }))
    expect(made.products[0].variants.map((v) => v.sku)).toEqual(["T-1"])
    expect(made.dropped).toMatchObject([{ SKU: "T-2", "Kept SKU": "", Reason: "no price" }])
  })

  it("keeps a name with no price at all as one hidden product that cannot be bought", () => {
    const made = plan(row({ "Retail Price": "0" }), carton({ "Retail Price": "" }))
    expect(made.products).toHaveLength(1)
    expect(made.products[0].status).toBe("draft")
    expect(made.products[0].variants.map((v) => v.stock)).toEqual([0, 0])
  })

  it.each(["baby formula or feeding bottle: legal check before listing", "gas bottle/refill: owner decision"])("keeps a held row (%s) hidden and unbuyable", (note) => {
    const product = only(row({ Visible: "no", Note: note }))
    expect(product.status).toBe("draft")
    expect(product.variants[0].stock).toBe(0)
  })

  it("never puts a held row in a product with rows that are not held", () => {
    const made = plan(row(), carton({ Visible: "no", Note: "gas bottle/refill: owner decision" }))
    expect(made.products[0].variants.map((v) => v.sku)).toEqual(["T-1"])
    expect(made.dropped).toMatchObject([{ SKU: "T-2", Reason: "held for legal or owner reasons" }])
  })
})

describe("the list for the owner", () => {
  it("quotes commas, quotes and line breaks, and reads back the same", () => {
    const rows = [{ A: 'say "hi", twice', B: "two\nlines" }]
    expect(parseCsv(toCsv(rows))).toEqual(rows)
  })
})

describe("regrouping what an earlier run made", () => {
  const file = [row(), row({ SKU: "T-2", Pack: "Carton" }), row({ SKU: "T-3" })]
  const made = planImport(file)
  const had = (id, skus, over = {}) => ({ id, images: [], videos: [], variants: skus.map((sku) => ({ sku })), ...over })

  it("removes a product whose sizes are not what the file now groups together", () => {
    expect(regroupRemovals(made, [had("a", ["T-1"]), had("b", ["T-2"]), had("c", ["T-3"])])).toEqual(["a", "b", "c"])
  })

  it("keeps a product that already has exactly the planned sizes", () => {
    expect(regroupRemovals(made, [had("a", ["T-1", "T-2"])])).toEqual([])
  })

  it("never removes a product with a SKU the file does not have, with no SKU, or with the owner's photos", () => {
    const others = [had("a", ["T-1", "OWN-1"]), had("b", [null]), had("c", ["T-3"], { images: [{ id: "i" }] })]
    expect(regroupRemovals(made, others)).toEqual([])
  })
})

describe("running it again", () => {
  const categories = new Map([["water", "cat-water"]])
  /** The shop as it is after the first run of `made`. */
  const shopWith = (made) =>
    made.products.map((p, n) => ({
      id: `p${n}`,
      title: p.title,
      status: p.status,
      categories: [{ id: "cat-water" }],
      variants: p.variants.map((v, m) => ({ ...v, id: `v${n}-${m}`, counted: true, on_hand: v.stock })),
    }))
  const first = () => plan(row(), row({ SKU: "T-2", Pack: "Carton", "Retail Price": "20.00" }))

  it("makes the products that are not there yet", () => {
    const ops = diffImport(first(), [], categories)
    expect(ops).toHaveLength(1)
    expect(ops[0]).toMatchObject({ type: "create", body: { title: "Test Water", status: "published", category_ids: ["cat-water"] } })
    expect(ops[0].body.variants).toHaveLength(2)
  })

  it("changes nothing when the shop already matches the file", () => {
    expect(diffImport(first(), shopWith(first()), categories)).toEqual([])
  })

  it("updates price and stock by SKU and leaves the owner's shown-or-hidden choice alone", () => {
    const shop = shopWith(first())
    shop[0].status = "draft"
    const next = plan(row({ "Retail Price": "3.00", Qty: "9" }), row({ SKU: "T-2", Pack: "Carton", "Retail Price": "20.00" }))
    expect(diffImport(next, shop, categories)).toEqual([
      { type: "variant", id: "v0-0", body: { price_paisa: 300 } },
      { type: "stock", id: "v0-0", count: 9 },
    ])
  })

  it("hides a published product that the file now marks not visible", () => {
    const next = plan(row({ Visible: "no" }), row({ SKU: "T-2", Pack: "Carton", "Retail Price": "20.00", Visible: "no" }))
    expect(diffImport(next, shopWith(first()), categories)).toEqual([{ type: "product", id: "p0", body: { status: "draft" } }])
  })

  it("adds a new pack size to the product that already holds its siblings", () => {
    const ops = diffImport(first(), shopWith(plan(row())), categories)
    expect(ops).toEqual([{ type: "add-variant", id: "p0", body: expect.objectContaining({ sku: "T-2" }) }])
  })

  it("leaves off a barcode that another product in the shop already has", () => {
    const other = [{ id: "x", title: "Owner's own", status: "published", categories: [], variants: [{ id: "xv", sku: null, barcode: "90000001" }] }]
    expect(diffImport(plan(row()), other, categories)[0].body.variants[0].barcode).toBeUndefined()
  })

  it("does not touch products whose SKUs are not in the file", () => {
    const other = [{ id: "x", title: "Demo", status: "published", categories: [], variants: [{ id: "xv", sku: null, barcode: null }] }]
    expect(diffImport(plan(), other, categories)).toEqual([])
  })
})
