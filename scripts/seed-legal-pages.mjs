// Saves the four legal page DRAFTS (scripts/legal-drafts/*.html) as blog posts with status "draft".
// Usage: pnpm seed:legal   (needs pnpm infra:up and the owner login in .env.dev-owner). Safe to run again: a slug that already
// exists (draft or published) is skipped and never overwritten. A draft is not public: /pages/<slug> shows the not-found page
// until the owner publishes the post in the admin screens (Blog), after the owner and a lawyer have read it.
// The texts hold [OWNER: ...] placeholders: each file lists them in its first HTML comment, which is cut out before saving.
import { readFileSync } from "node:fs"
import { createHash } from "node:crypto"

const BASE = process.env.SEED_API ?? "http://localhost:8088/api"
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) throw new Error("seed-legal-pages only runs against a local server")

const PAGES = [
  { slug: "terms", title: "Terms and conditions", file: "terms.html" },
  { slug: "privacy", title: "Privacy policy", file: "privacy.html" },
  { slug: "returns", title: "Returns and refunds", file: "returns.html" },
  { slug: "delivery-policy", title: "Delivery policy", file: "delivery-policy.html" },
]

const env = Object.fromEntries(
  readFileSync(".env.dev-owner", "utf8")
    .split("\n")
    .filter((l) => l.includes("="))
    .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
)

// nginx allows about 10 requests a second: go gently and wait out a 429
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

// every post slug that exists, drafts and published (the server would otherwise save a taken slug as "terms-2")
const taken = new Set()
for (let offset = 0; ; offset += 100) {
  const page = await api("GET", `/admin/blog-posts?limit=100&offset=${offset}`)
  for (const post of page.posts) taken.add(post.slug)
  if (offset + 100 >= page.count) break
}

/** The same key for the same slug every time, so a second run (or two at once) cannot make a second post. */
function keyFor(slug) {
  const h = createHash("sha1").update(`bhuiya-legal-draft:${slug}`).digest()
  h[6] = (h[6] & 0x0f) | 0x50
  h[8] = (h[8] & 0x3f) | 0x80
  const x = h.subarray(0, 16).toString("hex")
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`
}

for (const page of PAGES) {
  if (taken.has(page.slug)) {
    console.log(`skipped ${page.slug}: a post with that slug already exists`)
    continue
  }
  const html = readFileSync(new URL(`./legal-drafts/${page.file}`, import.meta.url), "utf8").replace(/<!--[\s\S]*?-->/g, "").trim()
  const res = await api("POST", "/admin/blog-posts", {
    key: keyFor(page.slug),
    title: page.title,
    slug: page.slug,
    content: html,
    lang: "en",
    status: "draft",
  })
  if (res.post.slug !== page.slug) console.warn(`warning: saved as "${res.post.slug}", not "${page.slug}"`)
  console.log(`${res.created ? "saved draft" : "already saved"} ${res.post.slug}`)
}
console.log("Drafts are not public. Fill in every [OWNER: ...] placeholder, have a lawyer read each page, then publish in the admin screens.")
