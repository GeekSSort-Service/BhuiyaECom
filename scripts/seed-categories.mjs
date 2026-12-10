// Puts the shop's category tree into a LOCAL shop: 12 departments in menu order, each with its sub-categories (the owner's
// category report, 2026-12-10, section B). Names and web addresses (handles) only, no product data: this repo is public.
// Usage: pnpm seed:categories   (needs pnpm infra:up and the owner login in .env.dev-owner). Safe to run again.
// What it does, deleting nothing:
//   1. makes each category that is missing; one whose handle is already taken (an old demo category such as "drinks") is
//      taken over: renamed, moved under its department and put in its place, so a handle is never doubled;
//   2. puts the demo products (scripts/seed-demo.mjs) into their sub-category;
//   3. hides the old demo and test categories (description "demo data" / "test data", or a name starting "test"/"apitest"),
//      so the menu shows the 12 departments only. They stay in the admin, switched off;
//   4. points the demo banners that linked to an old demo category at its new sub-category.
import { fileURLToPath } from "node:url"
import { signIn } from "./admin-api.mjs"

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")

/** [department, [sub-category, ...]] in the order the menu shows them. */
export const TREE = [
  ["Rice, Noodles & Tinned Food", ["Rice", "Noodles & Pasta", "Tinned Fish", "Tinned Meat", "Baked Beans, Spaghetti & Soups"]],
  ["Cooking & Baking", ["Cooking Oil", "Sauces, Pickles & Dressings", "Spices, Herbs & Stock Cubes", "Flour & Baking", "Sugar & Salt", "Dhal, Dried Beans, Nuts & Seeds"]],
  ["Breakfast, Tea & Coffee", ["Cereal", "Jam, Spreads & Honey", "Milk & Milo", "Coffee", "Tea"]],
  ["Drinks", ["Soft Drinks", "Water", "Juice & Cordial", "Energy, Iced Tea & Iced Coffee"]],
  ["Biscuits & Snacks", ["Sweet Biscuits & Cookies", "Cream Biscuits", "Crackers & Savoury Biscuits", "Wafers", "Packet Cakes & Indian Sweets", "Chips & Savoury Snacks", "Peanuts, Peas & Snack Mixes"]],
  ["Lollies & Chocolate", ["Lollies & Chewy Sweets", "Lollipops", "Bubble Gum & Chewing Gum", "Chocolate", "Gummies, Jelly & Dried Fruit Snacks"]],
  ["Frozen, Meat & Dairy", ["Chicken", "Sausages & Saveloys", "Lamb, Seafood & Other Meat", "Frozen Chips & Vegetables", "Eggs, Butter & Cheese", "Ice Cream & Ice Blocks"]],
  ["Bakery & Fresh Food", ["Bread & Rolls", "Scones, Buns & Cakes", "Fruit & Vegetables", "Hot Food (Kai Bar)"]],
  ["Health, Beauty & Baby", ["Nappies, Wipes & Baby Care", "Baby Food & Formula", "Soap, Body Wash & Hand Wash", "Hair Care", "Toothpaste & Toothbrushes", "Deodorant, Perfume & Body Spray", "Pads & Liners", "Skin, Shaving & First Aid"]],
  ["Cleaning, Laundry & Tissue", ["Laundry Powder & Soap", "Bleach & Fabric Softener", "Dishwashing", "Floor, Toilet & Surface Cleaners", "Scourers, Sponges & Brooms", "Toilet Paper & Tissues", "Insect Killer & Air Freshener"]],
  ["Kitchen & Home", ["Cups, Glasses & Bottles", "Plates, Bowls & Cutlery", "Pots, Pans & Kitchen Tools", "Containers, Buckets & Baskets", "Foil, Wrap, Bags & Disposables", "Appliances & Electronics", "Torches, Batteries, Candles & Lighters", "Hardware, Gas & Animal Feed"]],
  ["Clothing, School & Toys", ["Clothing", "Footwear", "Bags, Towels & Bedding", "School & Office Supplies", "Toys & Games", "Party & Gift Supplies"]],
]

/** The handle of a category in the tree: its name made into a web address ("Hot Food (Kai Bar)" -> hot-food-kai-bar). */
export const handleOf = slug

/** Demo product (seed-demo.mjs) -> the handle of the sub-category it belongs in. */
export const DEMO_HOMES = {
  "Rice 5kg": "rice", "Rice 10kg": "rice", "Flour 2kg": "flour-baking", "Oats 500g": "cereal",
  "Eggs, tray of 30": "eggs-butter-cheese", "Eggs, half tray": "eggs-butter-cheese", "Free-range eggs, 12": "eggs-butter-cheese",
  "Fresh bread, baked today": "bread-rolls", "Dinner rolls, 6": "bread-rolls", "Scones, 4": "scones-buns-cakes",
  "Orange juice 1L": "juice-cordial", "Tea bags, 100": "tea", "Instant coffee 200g": "coffee", "Spring water 6 x 1.5L": "water",
  "Tinned fish 425g": "tinned-fish", "Baked beans 400g": "baked-beans-spaghetti-soups", "Corned beef 340g": "tinned-meat", "Tinned tomatoes 400g": "baked-beans-spaghetti-soups",
  "Cooking oil 2L": "cooking-oil", "Cooking oil 750ml": "cooking-oil", "Coconut oil 500ml": "cooking-oil",
  "Bananas 1kg": "fruit-vegetables", "Apples, 6": "fruit-vegetables", "Tomatoes 1kg": "fruit-vegetables", "Sweet potato 1kg": "fruit-vegetables",
  "Chicken pieces 1kg": "chicken", "Lamb flaps 1kg": "lamb-seafood-other-meat", "Fresh tuna 500g": "lamb-seafood-other-meat",
  "Milk 1L": "milk-milo", "Cheese 250g": "eggs-butter-cheese", "Yoghurt 500g": "eggs-butter-cheese",
  "Laundry powder 1kg": "laundry-powder-soap", "Dish liquid 750ml": "dishwashing", "Toilet paper, 9": "toilet-paper-tissues",
}

/** Old demo category page -> its new home, for the demo banners' links (the first seed wrote "/categories/...", a page the shop does not have). */
const OLD_LINKS = Object.fromEntries(
  [["rice-grains", "rice"], ["bread-bakery", "bread-rolls"], ["eggs", "eggs-butter-cheese"]].flatMap(([from, to]) => [
    [`/category/${from}`, `/category/${to}`],
    [`/categories/${from}`, `/category/${to}`],
  ]),
)

const isOldDemoOrTest = (c) => ["demo data", "test data"].includes(c.description.trim().toLowerCase()) || /^(test|apitest)\b/i.test(c.name.trim())

/** Makes or takes over one category so it has this name, parent and place; answers it. Saves nothing that is already right. */
async function ensure(api, have, { name, parentId, position }) {
  const handle = slug(name)
  const found = have.find((c) => c.handle === handle)
  if (!found) {
    const made = (await api("POST", "/admin/categories", { name, handle, parent_id: parentId, position, description: "" })).category
    have.push(made)
    return { category: made, was: "made" }
  }
  const change = {}
  if (found.name !== name) change.name = name
  if (found.parent_id !== parentId) change.parent_id = parentId
  if (found.position !== position) change.position = position
  if (!found.active) change.active = true
  if (found.description !== "") change.description = ""
  if (Object.keys(change).length === 0) return { category: found, was: "kept" }
  const changed = (await api("POST", `/admin/categories/${found.id}`, change)).category
  have.splice(have.indexOf(found), 1, changed)
  return { category: changed, was: "taken over" }
}

/** The whole job with a signed-in caller; seed-demo.mjs runs it first. Answers the categories by handle. */
export async function seedCategories(api) {
  const have = (await api("GET", "/admin/categories")).categories
  const tally = { made: 0, kept: 0, "taken over": 0 }
  const tree = new Set()
  for (const [d, [department, subs]] of TREE.entries()) {
    const top = await ensure(api, have, { name: department, parentId: null, position: d })
    tally[top.was]++
    tree.add(top.category.id)
    for (const [s, sub] of subs.entries()) {
      const child = await ensure(api, have, { name: sub, parentId: top.category.id, position: s })
      tally[child.was]++
      tree.add(child.category.id)
    }
  }
  console.log(`categories: ${tally.made} made, ${tally["taken over"]} taken over, ${tally.kept} already right`)

  const byHandle = new Map(have.map((c) => [c.handle, c]))
  const products = (await api("GET", "/admin/products?limit=500")).products
  let moved = 0
  for (const product of products) {
    const home = byHandle.get(DEMO_HOMES[product.title])
    if (!home) continue
    if (product.categories.length === 1 && product.categories[0].id === home.id) continue
    await api("POST", `/admin/products/${product.id}`, { category_ids: [home.id] })
    moved++
  }
  console.log(`demo products moved to their sub-category: ${moved}`)

  let hidden = 0
  for (const c of have) {
    if (tree.has(c.id) || !c.active || !isOldDemoOrTest(c)) continue
    await api("POST", `/admin/categories/${c.id}`, { active: false })
    hidden++
  }
  console.log(`old demo and test categories hidden: ${hidden}`)

  // the demo banners pointed at the old demo categories, which are hidden now
  let relinked = 0
  for (const banner of (await api("GET", "/admin/banners")).banners ?? []) {
    const to = OLD_LINKS[banner.link ?? ""]
    if (!to) continue
    await api("POST", `/admin/banners/${banner.id}`, { link: to })
    relinked++
  }
  console.log(`demo banners pointed at the new categories: ${relinked}`)
  return byHandle
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { api } = await signIn()
  await seedCategories(api)
}
