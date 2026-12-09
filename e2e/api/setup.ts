// Runs once before the API tests: signs in as the owner and keeps the token in test-results/ (git-ignored). A kept token that
// still works is reused, so running the suite again and again does not use up the server's sign-in limit.
// Without a staff login (E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD, locally from .env.dev-owner) it keeps nothing and the tests
// that need staff are skipped, not failed.
import { mkdirSync, writeFileSync } from "node:fs"
import { expect, test as setup } from "@playwright/test"
import { TOKEN_FILE, staffHeaders } from "./helpers"

setup("sign in as the owner", async ({ request }) => {
  mkdirSync("test-results", { recursive: true })
  const email = process.env.E2E_OWNER_EMAIL
  const password = process.env.E2E_OWNER_PASSWORD
  setup.skip(!email || !password, "no E2E_OWNER_EMAIL / E2E_OWNER_PASSWORD: the staff tests will be skipped")
  // the server allows 8 sign-ins per e-mail in 15 minutes: keep using a token that still works instead of signing in again
  const kept = staffHeaders()
  if (kept && (await request.get("/admin/me", { headers: kept })).status() === 200) return
  const answer = await request.post("/admin/login", { data: { email, password } })
  expect(answer.status(), answer.status() === 429 ? "the server's sign-in limit is used up: wait 15 minutes or restart the api container" : "the owner login must work").toBe(200)
  const { token, expires_at: expires, staff } = await answer.json()
  // what a sign-in answers with
  expect(Date.parse(expires)).toBeGreaterThan(Date.now())
  expect(staff.email).toBe(email)
  expect(JSON.stringify(staff), "the answer must not carry a password or its hash").not.toMatch(/password|hash/i)
  writeFileSync(TOKEN_FILE, JSON.stringify({ token }))
})
