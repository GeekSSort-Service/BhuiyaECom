// Who may call what. The first test is built from docs/openapi/admin.json, so a new admin route that forgets its guard fails here.
import { readFileSync } from "node:fs"
import { expect, test } from "@playwright/test"
import { KEY, signIn, staffHeaders, strangerEmail, uniqueName } from "./helpers"

type Spec = { paths: Record<string, Record<string, unknown>> }
const spec = JSON.parse(readFileSync("docs/openapi/admin.json", "utf8")) as Spec
const METHODS = ["get", "post", "put", "patch", "delete"] as const
// the only admin operation that works without a token: it is how you get one
const OPEN = new Set(["POST /admin/login"])
const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
  METHODS.filter((m) => m in item).map((m) => ({ method: m.toUpperCase(), path })),
).filter((o) => o.path.startsWith("/admin/") && !OPEN.has(`${o.method} ${o.path}`))

const concrete = (path: string) => path.replace(/\{[^}]+\}/g, "00000000-0000-0000-0000-000000000000")

test.describe("every admin operation needs a signed-in staff member", () => {
  test("the sweep covers the whole contract", () => {
    expect(operations.length).toBeGreaterThan(150)
  })

  for (const [name, headers] of [
    ["no token", {}],
    ["a made-up token", { authorization: "Bearer not-a-real-token" }],
    ["a token of the wrong kind", { authorization: "Basic YWRtaW46YWRtaW4=" }],
  ] as const) {
    test(`is refused with 401 and the same error shape: ${name}`, async ({ request }) => {
      const wrong: string[] = []
      for (const { method, path } of operations) {
        const answer = await request.fetch(concrete(path), { method, headers, data: method === "GET" || method === "DELETE" ? undefined : {} })
        const body = await answer.json().catch(() => null)
        if (answer.status() !== 401 || body?.type !== "unauthorized") wrong.push(`${method} ${path} -> ${answer.status()} ${JSON.stringify(body)?.slice(0, 80)}`)
      }
      expect(wrong, "operations that did not answer 401 unauthorized").toEqual([])
    })
  }

  test("the store key does not open the admin", async ({ request }) => {
    const answer = await request.get("/admin/orders", { headers: { "x-publishable-api-key": KEY } })
    expect(answer.status()).toBe(401)
  })
})

// The server limits sign-ins (8 tries per e-mail in 15 minutes, 30 per address in 10), so these tests use as few as they can:
// one throwaway cashier does the wrong password, the role checks and the sign-out. The owner signs in once, in setup.ts.
test.describe("signing in and out", () => {
  test("a login with no body or the wrong fields is a 400, never a 500", async ({ request }) => {
    for (const data of [{}, { email: "a@b.co" }, { password: "x" }, { email: 5, password: [] }]) {
      const answer = await request.post("/admin/login", { data })
      expect(answer.status(), JSON.stringify(data)).toBe(400)
    }
  })
})

test.describe("a cashier: roles, wrong passwords and signing out", () => {
  let staff: Record<string, string>
  test.beforeEach(() => {
    const found = staffHeaders()
    test.skip(!found, "no staff login configured")
    staff = found as Record<string, string>
  })

  // the server keeps staff for ever, so the throwaway cashier is switched off when the test ends
  let switchOff: string | undefined
  test.afterEach(async ({ request }) => {
    if (switchOff && staff) await request.post(`/admin/staff/${switchOff}`, { headers: staff, data: { disabled: true } })
    switchOff = undefined
  })

  test("the till is open to a cashier, the rest is the owner's; wrong passwords reveal nothing; sign out kills the token", async ({ request }) => {
    const email = `${uniqueName("cashier").replace(/ /g, "-")}@example.com`
    const made = await request.post("/admin/staff", { headers: staff, data: { name: "Api Test Cashier", email, role: "cashier" } })
    expect(made.status(), await made.text()).toBe(200)
    const created = await made.json()
    switchOff = created.staff?.id
    const password = created.password ?? created.staff?.password ?? created.one_time_password
    test.skip(!password, "the server did not hand back a first password to sign in with")

    // a wrong password for a real account and an unknown e-mail give the same answer: no hint which one was wrong
    const wrong = await signIn(request, email, "definitely-wrong-password")
    const unknown = await signIn(request, strangerEmail(), "definitely-wrong-password")
    expect(wrong.status()).toBe(401)
    expect(unknown.status()).toBe(401)
    expect(await wrong.json()).toEqual(await unknown.json())

    const login = await signIn(request, email, password)
    expect(login.status()).toBe(200)
    const { token } = await login.json()
    const cashier = { authorization: `Bearer ${token}` }
    // from the router (server/src/http/mod.rs): the till is shared with cashiers, everything else is the owner's
    for (const path of ["/admin/staff", "/admin/products", "/admin/orders", "/admin/dashboard", "/admin/expenses", "/admin/reports/month", "/admin/purchases"]) {
      expect((await request.get(path, { headers: cashier })).status(), `a cashier on GET ${path}`).toBe(403)
    }
    for (const path of ["/admin/me", "/admin/settings", "/admin/counter", "/admin/counter/items"]) {
      expect((await request.get(path, { headers: cashier })).status(), `a cashier on GET ${path}`).toBe(200)
    }
    // a cashier cannot give themselves the owner role
    const mine = (await (await request.get("/admin/me", { headers: cashier })).json()).staff?.id
    if (mine) expect((await request.post(`/admin/staff/${mine}`, { headers: cashier, data: { role: "owner" } })).status()).toBe(403)

    expect((await request.post("/admin/logout", { headers: cashier })).status()).toBeLessThan(300)
    expect((await request.get("/admin/me", { headers: cashier })).status(), "the token must be dead after sign out").toBe(401)
  })
})
