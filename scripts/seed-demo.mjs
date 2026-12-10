// Fills a LOCAL shop with demo categories, products, drawn pictures and banners so the home page can be looked at.
// Usage: pnpm seed:demo   (needs pnpm infra:up and the owner login in .env.dev-owner). Safe to run again: it skips what exists.
// Everything is drawn here (no photos, no real brand pictures): replace it with real photos in the admin screens.
// Prices are in minor units (toea): 3290 = K32.90. Demo categories carry the description "demo data".
import { readFileSync, readdirSync, existsSync } from "node:fs"
import { createRequire } from "node:module"
import { randomUUID } from "node:crypto"

const BASE = process.env.SEED_API ?? "http://localhost:8088/api"
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) throw new Error("seed-demo only runs against a local server")

const env = Object.fromEntries(
  readFileSync(".env.dev-owner", "utf8")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
)

// sharp is not a direct dependency (next brings it): find it in the pnpm store
const store = "node_modules/.pnpm"
const sharpDir = readdirSync(store).find((d) => d.startsWith("sharp@"))
if (!sharpDir) throw new Error("sharp not found in node_modules/.pnpm (run pnpm install)")
const sharp = createRequire(import.meta.url)(`${process.cwd()}/${store}/${sharpDir}/node_modules/sharp`)

// nginx allows about 10 requests a second: go gently and wait out a 429 instead of going round nginx
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
async function polite(url, init) {
  for (let attempt = 0; attempt < 8; attempt++) {
    await pause(150)
    const res = await fetch(url, init)
    if (res.status !== 429) return res
    await pause(2000 * (attempt + 1))
  }
  throw new Error(`still rate-limited: ${url}`)
}

const login = await polite(`${BASE}/admin/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: env.E2E_OWNER_EMAIL, password: env.E2E_OWNER_PASSWORD }),
})
if (!login.ok) throw new Error(`sign-in failed: ${login.status}`)
const auth = { authorization: `Bearer ${(await login.json()).token}` }

async function api(method, path, body) {
  const res = await polite(`${BASE}${path}`, {
    method,
    headers: { ...auth, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : {}
}

// Sample delivery charges for a local shop (the old defaults were Bangladesh's 60 and 120). The owner sets the real ones in Admin > Delivery.
// Whole kina only, in toea: Port Moresby K10, the rest of PNG K25, no free-delivery threshold (the API tests count the fee on every order).
await api("POST", "/admin/delivery", { inside_fee_paisa: 1000, outside_fee_paisa: 2500, free_over_paisa: 0 })
console.log("delivery charges set: K10 / K25, no free delivery (sample values)")

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")

/** A drawn picture as a webp upload; returns the path the server keeps. */
async function upload(svg) {
  const bytes = await sharp(Buffer.from(svg)).webp({ quality: 88 }).toBuffer()
  const res = await polite(`${BASE}/admin/uploads`, { method: "POST", headers: { ...auth, "content-type": "application/octet-stream" }, body: bytes })
  if (!res.ok) throw new Error(`upload failed: ${res.status} ${await res.text()}`)
  return (await res.json()).path
}

function productSvg(name, tone) {
  const words = name.split(" ")
  const mid = Math.ceil(words.length / 2)
  const lines = words.length > 2 ? [words.slice(0, mid).join(" "), words.slice(mid).join(" ")] : [name]
  const text = lines
    .map((l, i) => `<text x="300" y="${300 + (i - (lines.length - 1) / 2) * 52 + 16}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="46" font-weight="700" fill="#1D1D1F">${esc(l)}</text>`)
    .join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600"><rect width="600" height="600" fill="#FFFFFF"/><circle cx="300" cy="300" r="250" fill="${tone}"/><circle cx="300" cy="300" r="250" fill="none" stroke="#1D1D1F" stroke-opacity=".08" stroke-width="3"/>${text}</svg>`
}

function bannerSvg(width, height, words, from, to, size) {
  const lines = words
    .map((l, i) => `<text x="${Math.round(width * 0.07)}" y="${Math.round(height / 2 + (i - (words.length - 1) / 2) * size * 1.15 + size * 0.34)}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" font-weight="800" fill="#1D1D1F">${esc(l)}</text>`)
    .join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><rect width="${width}" height="${height}" fill="url(#g)"/><circle cx="${Math.round(width * 0.86)}" cy="${Math.round(height * 0.5)}" r="${Math.round(height * 0.42)}" fill="#FFFFFF" fill-opacity=".35"/>${lines}</svg>`
}

// [name, handle-ish, tone for the pictures]
const TONES = ["#FFE6A3", "#F8E3A6", "#FFD97A", "#FBEFC8"]
const CATALOGUE = [
  ["Rice & grains", [["Rice 5kg", 3290, 3650], ["Rice 10kg", 6190], ["Flour 2kg", 890, 990], ["Oats 500g", 640]]],
  ["Eggs", [["Eggs, tray of 30", 2100, 2300], ["Eggs, half tray", 1150], ["Free-range eggs, 12", 1380]]],
  ["Bread & bakery", [["Fresh bread, baked today", 450], ["Dinner rolls, 6", 520], ["Scones, 4", 690]]],
  ["Drinks", [["Orange juice 1L", 780], ["Tea bags, 100", 920, 1050], ["Instant coffee 200g", 1850], ["Spring water 6 x 1.5L", 1190]]],
  ["Tinned food", [["Tinned fish 425g", 720, 800], ["Baked beans 400g", 410], ["Corned beef 340g", 980], ["Tinned tomatoes 400g", 380]]],
  ["Cooking oil", [["Cooking oil 2L", 2490], ["Cooking oil 750ml", 1090, 1190], ["Coconut oil 500ml", 1650]]],
  ["Fruit & vegetables", [["Bananas 1kg", 350], ["Apples, 6", 890], ["Tomatoes 1kg", 640], ["Sweet potato 1kg", 420]]],
  ["Meat & fish", [["Chicken pieces 1kg", 1690], ["Lamb flaps 1kg", 1490, 1650], ["Fresh tuna 500g", 1390]]],
  ["Dairy", [["Milk 1L", 520], ["Cheese 250g", 1190], ["Yoghurt 500g", 590]]],
  ["Household", [["Laundry powder 1kg", 1290], ["Dish liquid 750ml", 640], ["Toilet paper, 9", 1190, 1290]]],
]

const have = (await api("GET", "/admin/categories")).categories
const haveProducts = new Set((await api("GET", "/admin/products?limit=500")).products.map((p) => p.title))
let tone = 0
let madeProducts = 0
for (const [name, items] of CATALOGUE) {
  let category = have.find((c) => c.name === name)
  if (!category) {
    category = (await api("POST", "/admin/categories", { name, description: "demo data" })).category ?? (await api("GET", "/admin/categories")).categories.find((c) => c.name === name)
  }
  const id = category.id
  for (const [title, price, was] of items) {
    if (haveProducts.has(title)) continue
    const image = await upload(productSvg(title, TONES[tone++ % TONES.length]))
    await api("POST", "/admin/products", {
      title,
      status: "published",
      category_ids: [id],
      images: [image],
      variants: [{ title: "one", price_paisa: price, compare_at_paisa: was ?? null, stock: 40 }],
    })
    madeProducts++
  }
}
console.log(`products added: ${madeProducts}`)

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "")
const cats = (await api("GET", "/admin/categories")).categories
const link = (n) => `/categories/${cats.find((c) => c.name === n)?.handle ?? slug(n)}`

const BANNERS = [
  { title: "Weekend savings", placement: "slide", w: 1600, h: 560, words: ["Weekend savings", "on rice and flour"], size: 92, from: "#FFF4D6", to: "#FFD97A", link: link("Rice & grains"), button_label: "Shop now", rank: 1 },
  { title: "Fresh bread every morning", placement: "slide", w: 1600, h: 560, words: ["Fresh bread,", "every morning"], size: 92, from: "#FFFFFF", to: "#F8E3A6", link: link("Bread & bakery"), button_label: "See the bakery", rank: 2 },
  { title: "Big weekend savings", placement: "deals", w: 480, h: 880, words: ["Big", "weekend", "savings"], size: 76, from: "#FFD97A", to: "#F4B63B", link: link("Rice & grains"), rank: 1 },
  { title: "Baked every day", placement: "strip", w: 1600, h: 360, words: ["Baked every day at the Bhuiya bakery"], size: 70, from: "#F8E3A6", to: "#FFD97A", link: link("Bread & bakery"), rank: 1 },
  { title: "Pay when it arrives", placement: "strip", w: 1600, h: 360, words: ["Order on your phone. Pay when it arrives."], size: 70, from: "#FFF4D6", to: "#FBEFC8", link: "/store", rank: 2 },
  { title: "Eggs this week", placement: "after_hero", w: 1600, h: 360, words: ["Eggs, trays of 30, on special"], size: 70, from: "#FFFFFF", to: "#FFE6A3", link: link("Eggs"), rank: 1 },
]
const haveBanners = new Set(((await api("GET", "/admin/banners")).banners ?? []).map((b) => b.title))
let madeBanners = 0
for (const b of BANNERS) {
  if (haveBanners.has(b.title)) continue
  const image = await upload(bannerSvg(b.w, b.h, b.words, b.from, b.to, b.size))
  await api("POST", "/admin/banners", { title: b.title, image, link: b.link, button_label: b.button_label ?? null, placement: b.placement, rank: b.rank, key: randomUUID() })
  madeBanners++
}
for (const [title, to] of [["Weekend deals", link("Rice & grains")], ["New in store", "/store"]]) {
  if (haveBanners.has(title)) continue
  await api("POST", "/admin/banners", { title, link: to, placement: "pill", rank: 1, key: randomUUID() })
  madeBanners++
}
console.log(`banners added: ${madeBanners}`)

// The owner's page details for a few products, so the product page can be looked at in full (saving replaces what was there).
const DETAILS = {
  "Rice 5kg": {
    highlights: "Long grain | Each grain stays separate and fluffy.\nCleaned and checked before it is packed\nA 5 kg bag lasts a family about two weeks",
    who: "Families who cook rice every day.",
    how_to_use: "Rinse the rice twice in cold water.\nUse 2 cups of water to 1 cup of rice.\nBoil, then cover and simmer for 12 minutes.\nRest for 5 minutes before serving.",
    ingredients: "Long grain white rice",
    warnings: "Keep in a cool, dry place. Close the bag after opening.",
    origin: "Thailand", importer: "Bhuiya Group of Companies, Port Moresby", net_qty: "5 kg", batch: "RC-26-1204", refill_days: 14,
    faq: [{ q: "Does the rice need washing?", a: "Yes. Rinse it twice before cooking for the best result." }, { q: "How long does a bag keep?", a: "Up to 12 months in a closed container, kept dry and cool." }],
    videos: [],
  },
  "Eggs, tray of 30": {
    highlights: "Collected fresh | Packed within a day of collecting.\nChecked one by one\nGraded medium to large",
    who: "Anyone who bakes or cooks every day.",
    how_to_use: "Keep in the fridge once home.\nCook until the white is set and the yolk is as you like it.",
    ingredients: "Eggs",
    warnings: "Wash your hands after touching raw eggs. Cook well for young children and anyone unwell.",
    origin: "Papua New Guinea", importer: "", net_qty: "30 eggs", batch: "",
    faq: [{ q: "Are they free-range?", a: "These are not. Look for our free-range eggs in the same aisle." }],
    videos: [],
  },
  "Fresh bread, baked today": {
    highlights: "Baked this morning in our own bakery\nNo added colours\nSoft inside, golden outside",
    who: "Breakfast and lunch boxes.",
    how_to_use: "Keep wrapped and eat within 3 days.\nFreeze slices to keep it longer.",
    ingredients: "Wheat flour\nWater\nYeast\nSalt\nSugar\nVegetable oil",
    warnings: "Contains wheat (gluten). May contain traces of egg and milk.",
    origin: "Port Moresby", importer: "", net_qty: "1 loaf, 650 g", batch: "",
    faq: [], videos: [],
  },
  "Cooking oil 2L": {
    highlights: "Light taste, good for frying and baking\nClear, clean oil",
    who: "Everyday cooking.",
    how_to_use: "Keep the cap closed and the bottle out of the sun.",
    ingredients: "Refined vegetable oil",
    warnings: "Hot oil can burn. Never leave a pan of hot oil alone.",
    origin: "Malaysia", importer: "Bhuiya Group of Companies, Port Moresby", net_qty: "2 L", batch: "OIL-26-1101",
    faq: [{ q: "Can I deep fry with it?", a: "Yes. It handles high heat well." }], videos: [],
  },
}
const everyProduct = (await api("GET", "/admin/products?limit=500")).products
let described = 0
for (const [title, details] of Object.entries(DETAILS)) {
  const product = everyProduct.find((p) => p.title === title)
  if (!product) continue
  await api("POST", `/admin/products/${product.id}/page`, { details, restricted: false })
  described++
}
console.log(`page details saved: ${described}`)

// Demo reviews for Rice 5kg (the shop allows 5 new reviews per 10 minutes from one address, so exactly 5). They wait for the owner,
// so they are approved here the way the owner would; one gets the shop's reply. Safe to run again (the same phone and words answer
// as the first time; a review already there is not duplicated).
const publishable = readFileSync(".env", "utf8").split("\n").find((l) => l.startsWith("PUBLISHABLE_KEY="))?.slice("PUBLISHABLE_KEY=".length).trim() ?? "pk_local_development"
const rice = everyProduct.find((p) => p.title === "Rice 5kg")
const REVIEWS = [
  ["Ana Kila", "70001001", 5, "Lovely rice", "Cooks well and every grain stays separate. The bag lasted us nearly three weeks."],
  ["Joseph Tau", "70001002", 4, "Good value", "Clean rice, good price for 5 kg. Delivery was quick too."],
  ["Mary Vagi", "70001003", 5, "Our family favourite", "We buy this every fortnight now. Soft and fluffy, and no stones."],
  ["Peter Gari", "70001004", 3, null, "It is fine for the price. I would like a bigger bag with a better seal."],
  ["Grace Mea", "70001005", 4, "Tastes fresh", "Smells fresh and cooks in about twelve minutes, just as it says."],
]
if (rice) {
  const store = `prod_${rice.id.replaceAll("-", "")}` // the shop front names a product prod_ + its id without dashes
  // straight to the local server, each reviewer from their own address, as the storefront's server does (nginx would count them all as one)
  const direct = BASE.replace(/:8088\/api$/, ":9100")
  let n = 0
  for (const [name, phone, rating, title, body] of REVIEWS) {
    const res = await polite(`${direct}/store/reviews`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-publishable-api-key": publishable, "x-forwarded-for": `203.0.113.${10 + n++}` },
      body: JSON.stringify({ product_id: store, name, phone, rating, ...(title ? { title } : {}), body }),
    })
    if (!res.ok && res.status !== 429) console.log(`review for ${name}: ${res.status} ${(await res.text()).slice(0, 100)}`)
  }
  const waiting = (await api("GET", "/admin/reviews?status=pending&limit=50")).reviews
  let approved = 0
  for (const review of waiting) {
    if (!REVIEWS.some(([name]) => name === review.name)) continue
    const reply = review.name === "Peter Gari" ? "Thank you, Peter. We are looking at a resealable bag for the next delivery." : undefined
    await api("POST", `/admin/reviews/${review.id}`, { status: "published", ...(reply ? { reply } : {}) })
    approved++
  }
  console.log(`reviews approved: ${approved}`)
}

// A demo bundle ("Frequently bought together") on Rice 5kg, so the product page shows it. Skipped when it is already there.
{
  const oil = everyProduct.find((p) => p.title === "Cooking oil 2L")
  const riceVariant = rice?.variants?.[0]?.id
  const oilVariant = oil?.variants?.[0]?.id
  const have = (await api("GET", "/admin/bundles")).bundles ?? []
  if (riceVariant && oilVariant && !have.some((b) => b.title === "Weekend rice and oil pack")) {
    await api("POST", "/admin/bundles", {
      key: randomUUID(),
      title: "Weekend rice and oil pack",
      badge: "Save 15%",
      deal: "percent",
      percent: 15,
      items: [{ variant_id: riceVariant, quantity: 1 }, { variant_id: oilVariant, quantity: 1 }],
    })
    console.log("bundle added: Weekend rice and oil pack")
  }
}
