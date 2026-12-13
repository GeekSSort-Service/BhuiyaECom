// Loads the shop's POS file (CSV with the website's departments and names) into a LOCAL shop through the admin API.
// Usage: pnpm import:pos <file.csv> [--dry-run] [--regroup]   (needs pnpm infra:up, the categories and .env.dev-owner)
// Rows left out of the shop are listed for the owner in bhuiya-duplicates-to-check.csv beside the file. --regroup removes
// (soft delete) products an earlier run grouped differently, so they are made again as the file now groups them.
// The file holds the client's data: keep it outside this public repo. Safe to run again or after a stop: products are
// matched by SKU, so only what is missing or different is sent. Rules: scripts/import-pos-plan.mjs.
import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { signIn } from "./admin-api.mjs"
import { diffImport, parseCsv, planImport, regroupRemovals, toCsv } from "./import-pos-plan.mjs"

const args = process.argv.slice(2).filter((a) => a !== "--")
const dryRun = args.includes("--dry-run")
const regroup = args.includes("--regroup")
const file = args.find((a) => !a.startsWith("--"))
if (!file) throw new Error("usage: pnpm import:pos <file.csv> [--dry-run] [--regroup]")

const count = (things, key) => things.reduce((all, t) => ({ ...all, [key(t)]: (all[key(t)] ?? 0) + 1 }), {})
const plan = planImport(parseCsv(readFileSync(file, "utf8")))
console.log("planned products:", plan.products.length, count(plan.products, (p) => p.status))
console.log("planned variants:", plan.products.reduce((n, p) => n + p.variants.length, 0))
console.log("rows not imported:", plan.skipped)
console.log("rows left out of a product:", count(plan.dropped, (d) => d.Reason))

const report = resolve(join(dirname(file), "bhuiya-duplicates-to-check.csv"))
// the client's data never goes into this public repo
if (report.startsWith(`${process.cwd()}/`)) throw new Error("keep the file outside the repo")
writeFileSync(report, toCsv(plan.dropped))
console.log(`list for the owner: ${report}`)

const { api } = await signIn()
const categoryIds = new Map((await api("GET", "/admin/categories")).categories.map((c) => [c.handle, c.id]))

async function allProducts() {
  const found = []
  for (;;) {
    // 100 is the most the server gives at once
    const page = await api("GET", `/admin/products?limit=100&offset=${found.length}`)
    found.push(...page.products)
    if (page.products.length === 0 || found.length >= page.count) return found
  }
}

const send = {
  create: (op) => api("POST", "/admin/products", op.body),
  product: (op) => api("POST", `/admin/products/${op.id}`, op.body),
  "add-variant": (op) => api("POST", `/admin/products/${op.id}/variants`, op.body),
  variant: (op) => api("POST", `/admin/variants/${op.id}`, op.body),
  stock: (op) => api("POST", `/admin/variants/${op.id}/stock`, { count: op.count }),
}

let existing = await allProducts()
const stale = regroupRemovals(plan, existing)
console.log(`products grouped differently from the file: ${stale.length}${stale.length && !regroup ? " (--regroup remakes them)" : ""}`)
if (regroup) {
  if (!dryRun) {
    for (const [n, id] of stale.entries()) {
      await api("DELETE", `/admin/products/${id}`)
      if ((n + 1) % 500 === 0) console.log(`removed ${n + 1} of ${stale.length}`)
    }
  }
  const gone = new Set(stale)
  existing = dryRun ? existing.filter((p) => !gone.has(p.id)) : await allProducts()
}

const ops = diffImport(plan, existing, categoryIds)
console.log(dryRun ? "would send:" : "to send:", ops.length, count(ops, (op) => op.type))
if (!dryRun) {
  let failed = 0
  let inARow = 0
  for (const [n, op] of ops.entries()) {
    try {
      await send[op.type](op)
      inARow = 0
    } catch (error) {
      failed++
      console.log(`failed (${op.type} ${op.id ?? op.body.variants[0].sku}): ${error.message}`)
      if (++inARow >= 20) throw new Error("20 failures in a row: stopped. Fix the cause and run again")
    }
    if ((n + 1) % 500 === 0) console.log(`${n + 1} of ${ops.length}`)
  }
  console.log(`done: ${ops.length - failed} sent, ${failed} failed`)
  if (failed) process.exitCode = 1
}
