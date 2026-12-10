// The pure rules of the POS import (scripts/import-pos.mjs): the categorised POS file -> the shop's products, and what to
// change in a shop that already has some of them. No I/O. Only the fields named here ever leave the file (no cost price).
import { TREE, handleOf } from "./seed-categories.mjs"

/** RFC 4180: quoted fields may hold commas, doubled quotes and line breaks. The first line names the columns. */
export function parseCsv(text) {
  const lines = []
  let line = [], field = "", quoted = false
  const src = text.replace(/^﻿/, "")
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (src[i + 1] === '"') field += src[++i]
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ",") (line.push(field), (field = ""))
    else if (c === "\n") (lines.push([...line, field]), (line = []), (field = ""))
    else if (c !== "\r") field += c
  }
  if (field !== "" || line.length) lines.push([...line, field])
  const [head = [], ...rows] = lines
  return rows.map((cells) => Object.fromEntries(head.map((name, i) => [name, cells[i] ?? ""])))
}

// only a department and sub-category of the website's own tree is imported: held, till and unsorted rows are in neither
const PLACES = new Set(TREE.flatMap(([department, subs]) => subs.map((sub) => `${department}|${sub}`)))
const DEPARTMENTS = new Set(TREE.map(([department]) => department))
const HELD = /owner\/legal decision|till item/i
// imported, but never buyable and never beside other rows (formula, gas: waiting for the legal or owner answer)
const HELD_BACK = /legal check|owner decision/i

/** "5.9" -> 590, by digits so no float touches money. Empty is no price (0); anything else unreadable is null. */
function toToea(text) {
  const found = /^(\d*)(?:\.(\d{1,2}))?$/.exec(text.trim())
  return found ? Number(found[1] || 0) * 100 + Number((found[2] ?? "").padEnd(2, "0")) : null
}

/** One row -> one item, or the reason it is left out. */
function toItem(row, order) {
  const department = row.Department.trim()
  if (!DEPARTMENTS.has(department)) return { skip: department || "no department" }
  if (HELD.test(row.Note)) return { skip: "marked held or till item" }
  const sub = row["Sub-category"].trim()
  if (!PLACES.has(`${department}|${sub}`)) return { skip: "no such category" }
  const name = row["Web Product Name"].trim()
  const sku = row.SKU.trim()
  if (!name || !sku) return { skip: "no name or SKU" }
  const price = toToea(row["Retail Price"])
  const qty = row.Qty.trim()
  if (price === null || !/^(-?\d+)?$/.test(qty)) return { skip: "unreadable price or count" }
  const size = row.Size.trim()
  const pack = row.Pack.trim()
  const code = row.Barcode.trim()
  return {
    row, order, name, sku, size, pack, price,
    held: HELD_BACK.test(row.Note),
    category: handleOf(sub),
    visible: row.Visible.trim().toLowerCase() === "yes",
    stock: Math.max(0, Number(qty)),
    // the till's rule is 4 to 64 characters; the POS also holds price words and decimals that are no barcode
    barcode: /^[A-Za-z0-9-]{4,64}$/.test(code) ? code : null,
    label: [size, size && pack === "Single" ? "" : pack].filter(Boolean).join(", ") || "Single",
  }
}

const ready = (i) => !i.held && i.visible && i.price > 0 && i.stock > 0

/** Orders items by a list of keys, smallest first. */
const by = (keys) => (a, b) => keys(a).map((v, n) => v - keys(b)[n]).find((d) => d !== 0) ?? 0

/** One row of the list for the owner: why a row is not in the shop. Only these columns of the file go out (never a cost). */
const left = (item, reason, keptSku = "") => ({
  Reason: reason,
  SKU: item.sku,
  "Kept SKU": keptSku,
  ...Object.fromEntries(["Web Product Name", "Sub-category", "Size", "Pack", "Retail Price", "Qty", "Barcode", "Visible", "Note"].map((c) => [c, item.row[c] ?? ""])),
})

/** The rows of one name and sub-category that become its variants; the rest go on `dropped`. */
function variantsOf(group, dropped) {
  let rows = group
  const open = rows.filter((i) => !i.held)
  if (open.length && open.length < rows.length) {
    dropped.push(...rows.filter((i) => i.held).map((i) => left(i, "held for legal or owner reasons")))
    rows = open
  }
  // several SKUs for one size and pack: one is kept, their stock is not added up
  const kept = new Map()
  for (const item of [...rows].sort(by((i) => [!ready(i), !(i.price > 0), !i.visible, -i.stock, i.order]))) {
    const label = item.label.toLowerCase()
    if (kept.has(label)) dropped.push(left(item, "same name, size and pack", kept.get(label).sku))
    else kept.set(label, item)
  }
  const sizes = [...kept.values()]
  // beside a priced size, one without a price would show as K0
  const priced = sizes.filter((i) => i.price > 0)
  if (!priced.length) return sizes
  dropped.push(...sizes.filter((i) => !(i.price > 0)).map((i) => left(i, "no price")))
  return priced
}

function product(items) {
  const visible = items.some((i) => i.visible)
  // what can be bought comes first (the shop front adds the first variant it can), then the cheapest
  const sorted = [...items].sort(by((i) => [!ready(i), i.price, i.order]))
  return {
    title: items[0].name,
    category: items[0].category,
    status: items.some(ready) ? "published" : "draft",
    visible,
    variants: sorted.map((i) => ({
      title: i.label,
      sku: i.sku,
      barcode: i.barcode,
      price_paisa: i.price,
      // no stock: held, no price, or a not-visible size shown beside visible ones
      stock: i.held || !(i.price > 0) || (visible && !i.visible) ? 0 : i.stock,
    })),
  }
}

export function planImport(rows) {
  const skipped = {}
  const dropped = []
  const groups = new Map()
  const skus = new Set()
  rows.forEach((row, order) => {
    const item = toItem(row, order)
    if (item.skip) return void (skipped[item.skip] = (skipped[item.skip] ?? 0) + 1)
    // the POS repeats some SKUs and the shop allows one each: the later ones get -2, -3, in file order
    let sku = item.sku
    for (let n = 2; skus.has(sku); n++) sku = `${item.sku}-${n}`
    skus.add(sku)
    const key = JSON.stringify([item.name, item.category])
    groups.set(key, [...(groups.get(key) ?? []), { ...item, sku }])
  })
  const sizes = [...groups.values()].map((group) => variantsOf(group, dropped))
  // a barcode goes to one variant only (the shop's rule): a buyable one, then the single piece, then the first
  const taken = new Set()
  for (const item of sizes.flat().sort(by((i) => [!ready(i), !i.visible, i.pack !== "Single", i.order]))) {
    if (taken.has(item.barcode)) item.barcode = null
    else if (item.barcode) taken.add(item.barcode)
  }
  return { products: sizes.map(product), skipped, dropped, fileSkus: skus }
}

/**
 * Products an earlier run made that do not hold exactly the sizes the file now groups together, to be removed and made
 * again. Only ones whose every SKU is in the file, and never one with photos or videos (the owner's work).
 */
export function regroupRemovals({ products, fileSkus }, existing) {
  const key = (variants) => JSON.stringify(variants.map((v) => v.sku).sort())
  const planned = new Set(products.map((p) => key(p.variants)))
  return existing
    .filter((p) => !p.images?.length && !p.videos?.length && p.variants.length && p.variants.every((v) => fileSkus.has(v.sku)))
    .filter((p) => !planned.has(key(p.variants)))
    .map((p) => p.id)
}

export function toCsv(rows) {
  if (!rows.length) return ""
  const cell = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)
  const columns = Object.keys(rows[0])
  return [columns, ...rows.map((r) => columns.map((c) => r[c]))].map((line) => line.map(cell).join(",") + "\r\n").join("")
}

const newVariant = ({ barcode, ...variant }, free) => (barcode && free(barcode) ? { ...variant, barcode } : variant)

/**
 * What to send so the shop matches the plan, matched by SKU. `existing` is the shop's products as the admin API lists them.
 * A product already there keeps the owner's shown-or-hidden choice, except that a not-visible one is hidden.
 */
export function diffImport({ products }, existing, categoryIds) {
  const bySku = new Map()
  const barcodes = new Map()
  for (const had of existing) {
    for (const variant of had.variants) {
      if (variant.sku) bySku.set(variant.sku, { had, variant })
      if (variant.barcode) barcodes.set(variant.barcode, variant.id)
    }
  }
  const hidden = new Set(products.filter((p) => !p.visible).flatMap((p) => p.variants.map((v) => v.sku)))
  const claimed = new Set()
  const ops = []
  for (const planned of products) {
    const category = categoryIds.get(planned.category)
    if (!category) throw new Error(`no category ${planned.category}: run pnpm seed:categories first`)
    const had = planned.variants.map((v) => bySku.get(v.sku)).find(Boolean)?.had
    if (!had) {
      const variants = planned.variants.map((v) => newVariant(v, (code) => !barcodes.has(code)))
      ops.push({ type: "create", body: { title: planned.title, status: planned.status, category_ids: [category], variants } })
      continue
    }
    // one product is renamed and moved by one planned product only, or two could take turns on every run
    if (!claimed.has(had.id)) {
      claimed.add(had.id)
      const body = {}
      if (had.title !== planned.title) body.title = planned.title
      if (had.categories.length !== 1 || had.categories[0].id !== category) body.category_ids = [category]
      if (had.status === "published" && had.variants.every((v) => hidden.has(v.sku))) body.status = "draft"
      if (Object.keys(body).length) ops.push({ type: "product", id: had.id, body })
    }
    for (const want of planned.variants) {
      const found = bySku.get(want.sku)
      const free = (code) => !barcodes.has(code) || barcodes.get(code) === found?.variant.id
      if (!found) {
        ops.push({ type: "add-variant", id: had.id, body: newVariant(want, free) })
        continue
      }
      const now = found.variant
      const body = {}
      if (now.title !== want.title) body.title = want.title
      if (now.price_paisa !== want.price_paisa) body.price_paisa = want.price_paisa
      // a barcode is only ever set: one the owner added where the file has none stays
      if (want.barcode && now.barcode !== want.barcode && free(want.barcode)) body.barcode = want.barcode
      if (Object.keys(body).length) ops.push({ type: "variant", id: now.id, body })
      if (!now.counted || now.on_hand !== want.stock) ops.push({ type: "stock", id: now.id, count: want.stock })
    }
  }
  return ops
}
