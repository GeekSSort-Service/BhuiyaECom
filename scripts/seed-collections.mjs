// Puts three SAMPLE collections into a LOCAL shop, filled with the demo products (scripts/seed-demo.mjs), so the
// storefront's menu row and collection pages have something to show. They are examples, not the owner's offers.
// Usage: pnpm seed:collections   (needs pnpm infra:up and the owner login in .env.dev-owner). Safe to run again: one
// already there is not made twice, and its products are set again only while its description still says it is a sample.
import { randomUUID } from "node:crypto"
import { signIn } from "./admin-api.mjs"

const SAMPLE = "Sample collection (demo data)."

const COLLECTIONS = [
  {
    handle: "breakfast-picks",
    title: "Breakfast Picks",
    products: ["Oats 500g", "Fresh bread, baked today", "Eggs, tray of 30", "Milk 1L", "Orange juice 1L", "Tea bags, 100", "Instant coffee 200g"],
  },
  {
    handle: "school-lunch",
    title: "School Lunch",
    products: ["Dinner rolls, 6", "Cheese 250g", "Yoghurt 500g", "Apples, 6", "Bananas 1kg", "Scones, 4", "Spring water 6 x 1.5L"],
  },
  {
    handle: "cleaning-day",
    title: "Cleaning Day",
    products: ["Laundry powder 1kg", "Dish liquid 750ml", "Toilet paper, 9"],
  },
]

const { api } = await signIn()
const products = (await api("GET", "/admin/products?limit=500")).products
const idOf = new Map(products.map((p) => [p.title, p.id]))
const have = (await api("GET", "/admin/collections")).collections

for (const [position, sample] of COLLECTIONS.entries()) {
  const product_ids = sample.products.map((title) => idOf.get(title)).filter(Boolean)
  const missing = sample.products.length - product_ids.length
  const found = have.find((c) => c.handle === sample.handle)
  if (!found) {
    await api("POST", "/admin/collections", { title: sample.title, handle: sample.handle, description: SAMPLE, position, product_ids, key: randomUUID() })
  } else if (found.description === SAMPLE) {
    await api("POST", `/admin/collections/${found.id}`, { product_ids })
  }
  console.log(`${sample.title}: ${found ? "already there" : "made"}, ${product_ids.length} demo products${missing ? ` (${missing} not found: run pnpm seed:demo first)` : ""}`)
}
