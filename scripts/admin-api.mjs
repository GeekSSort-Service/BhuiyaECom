// The owner's sign-in and a gentle admin API client, shared by the local seed scripts (seed-categories, seed-demo).
// Local only: it refuses any server that is not this machine. The login comes from .env.dev-owner (never committed).
import { readFileSync } from "node:fs"

export const BASE = process.env.SEED_API ?? "http://localhost:8088/api"
if (!/^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) throw new Error("the seed scripts only run against a local server")

// nginx allows about 10 requests a second: go gently and wait out a 429 instead of going round nginx
const pause = (ms) => new Promise((r) => setTimeout(r, ms))
export async function polite(url, init) {
  for (let attempt = 0; attempt < 8; attempt++) {
    await pause(150)
    const res = await fetch(url, init)
    if (res.status !== 429) return res
    await pause(2000 * (attempt + 1))
  }
  throw new Error(`still rate-limited: ${url}`)
}

/** Signs the owner in once (nginx allows 5 sign-ins a minute) and answers the bearer header and a JSON caller. */
export async function signIn() {
  const env = Object.fromEntries(
    readFileSync(".env.dev-owner", "utf8")
      .split("\n")
      .filter((l) => l.includes("="))
      .map((l) => [l.slice(0, l.indexOf("=")).trim(), l.slice(l.indexOf("=") + 1).trim()]),
  )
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
  return { auth, api }
}
