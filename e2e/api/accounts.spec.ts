// Staff accounts and sessions: how people sign in, stay signed in, and are signed out. Each test makes its own throwaway
// logins (and switches them off at the end) and signs in from its own address, so tests do not use up each other's limits.
// Shop customers have no accounts yet: these tests are about the people who run the shop.
import { expect, test } from "@playwright/test"
import { bearer, disableStaff, newStaff, signIn, staffHeaders, strangerEmail, testAddress, type TestStaff } from "./helpers"

let owner: Record<string, string>
test.beforeEach(() => {
  const staff = staffHeaders()
  test.skip(!staff, "no staff login configured")
  owner = staff as Record<string, string>
})

/** Runs a test body with a fresh login and always switches it off afterwards. */
async function withStaff(request: Parameters<typeof newStaff>[0], role: "owner" | "cashier", body: (staff: TestStaff) => Promise<void>) {
  const staff = await newStaff(request, owner, role)
  try {
    await body(staff)
  } finally {
    await disableStaff(request, owner, staff.id)
  }
}

test.describe("signing in", () => {
  test("the e-mail ignores capitals and spaces, the password does not", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      expect((await signIn(request, staff.email.toUpperCase(), staff.password)).status(), "capitals in the e-mail").toBe(200)
      expect((await signIn(request, `  ${staff.email}  `, staff.password)).status(), "spaces around the e-mail").toBe(200)
      const flipped = [...staff.password].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join("")
      if (flipped !== staff.password) expect((await signIn(request, staff.email, flipped)).status(), "another case of the password").toBe(401)
      expect((await signIn(request, staff.email, `${staff.password} `)).status(), "a space after the password").toBe(401)
      expect((await signIn(request, staff.email, "")).status(), "an empty password").toBe(401)
    })
  })

  test("credentials are only read from the request body, never from the address", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      const viaUrl = await request.get(`/admin/login?email=${encodeURIComponent(staff.email)}&password=${encodeURIComponent(staff.password)}`)
      expect(viaUrl.status()).toBe(405)
      const form = await request.post("/admin/login", { form: { email: staff.email, password: staff.password } })
      expect(form.status(), "a form post is not a JSON sign-in").toBe(400)
    })
  })

  test("each sign-in gets a new random token that is not a JWT, valid for 10 hours, with no cookie", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      const first = await signIn(request, staff.email, staff.password)
      const second = await signIn(request, staff.email, staff.password)
      const a = await first.json()
      const b = await second.json()
      expect(a.token, "a fresh token each time (no session fixation)").not.toBe(b.token)
      expect(a.token).toMatch(/^[A-Za-z0-9_-]{40,}$/)
      expect(a.token, "an opaque token, not a JWT with readable claims").not.toContain(".")
      const hours = (Date.parse(a.expires_at) - Date.now()) / 3_600_000
      expect(hours, "the session runs out 10 hours after signing in").toBeGreaterThan(9.9)
      expect(hours).toBeLessThanOrEqual(10)
      expect(first.headers()["set-cookie"], "nothing is kept in a cookie").toBeUndefined()
      expect(first.headers()["cache-control"] ?? "", "a token must not be cached").toMatch(/no-store|no-cache|private/)
    })
  })

  test("two sign-ins can be open at once, and each one can be ended on its own", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      const one = bearer((await (await signIn(request, staff.email, staff.password)).json()).token)
      const two = bearer((await (await signIn(request, staff.email, staff.password)).json()).token)
      expect((await request.get("/admin/me", { headers: one })).status()).toBe(200)
      expect((await request.get("/admin/me", { headers: two })).status()).toBe(200)
      await request.post("/admin/logout", { headers: one })
      expect((await request.get("/admin/me", { headers: one })).status()).toBe(401)
      expect((await request.get("/admin/me", { headers: two })).status(), "the other sign-in stays").toBe(200)
    })
  })

  test("a token that was altered, or sent another way, signs nobody in", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      const { token } = await (await signIn(request, staff.email, staff.password)).json()
      const last = token.at(-1) === "a" ? "b" : "a"
      for (const [what, headers] of [
        ["one character changed", bearer(token.slice(0, -1) + last)],
        ["cut short", bearer(token.slice(0, 20))],
        ["something added", bearer(`${token}x`)],
        ["in capitals", bearer(token.toUpperCase())],
        ["as a cookie only", { cookie: `token=${token}; session=${token}` }],
        ["in the wrong header", { "x-auth-token": token }],
        ["with the wrong scheme", { authorization: `Basic ${token}` }],
      ] as const) {
        expect((await request.get("/admin/me", { headers })).status(), what).toBe(401)
      }
      expect((await request.get("/admin/me", { headers: bearer(token) })).status(), "the real token still works").toBe(200)
    })
  })
})

test.describe("too many wrong passwords", () => {
  test("8 wrong tries lock that login for everyone, from any address; other logins are not affected", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      await withStaff(request, "cashier", async (other) => {
        const address = testAddress()
        const answers: number[] = []
        for (let i = 0; i < 9; i++) answers.push((await signIn(request, staff.email, `wrong-password-${i}`, address)).status())
        expect(answers.slice(0, 8), "the first 8 tries are plain refusals").toEqual(Array(8).fill(401))
        expect(answers[8], "the 9th is a 'wait' answer").toBe(429)
        const locked = await signIn(request, staff.email, staff.password, address)
        expect(locked.status(), "even the right password waits").toBe(429)
        expect((await locked.json()).type).toBe("not_allowed")
        expect((await signIn(request, staff.email, staff.password, testAddress())).status(), "an attacker cannot just change address").toBe(429)
        expect((await signIn(request, other.email, other.password, address)).status(), "another login from the same address is fine").toBe(200)
      })
    })
  })
})

test.describe("passwords", () => {
  test("only an owner sets a new password, for someone else: the old password and old sessions stop at once", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      const old = bearer((await (await signIn(request, staff.email, staff.password)).json()).token)
      const reset = await request.post(`/admin/staff/${staff.id}/password`, { headers: owner })
      expect(reset.status()).toBe(200)
      expect(reset.headers()["cache-control"] ?? "", "a password is shown once and never cached").toMatch(/no-store/)
      const fresh = (await reset.json()).password as string
      expect(fresh.length, "a password the server made is long enough").toBeGreaterThanOrEqual(10)
      expect(fresh).not.toBe(staff.password)
      expect((await request.get("/admin/me", { headers: old })).status(), "the open session ended").toBe(401)
      expect((await signIn(request, staff.email, staff.password)).status(), "the old password stopped").toBe(401)
      expect((await signIn(request, staff.email, fresh)).status(), "the new password works").toBe(200)
      const again = (await (await request.post(`/admin/staff/${staff.id}/password`, { headers: owner })).json()).password
      expect(again, "every new password is different").not.toBe(fresh)
    })
  })

  test("a cashier cannot set anyone's password, an owner cannot set their own here, and nobody sees a password later", async ({ request }) => {
    await withStaff(request, "cashier", async (cashier) => {
      const token = bearer((await (await signIn(request, cashier.email, cashier.password)).json()).token)
      expect((await request.post(`/admin/staff/${cashier.id}/password`, { headers: token })).status()).toBe(403)
      const me = (await (await request.get("/admin/me", { headers: owner })).json()).staff.id
      const own = await request.post(`/admin/staff/${me}/password`, { headers: owner })
      expect(own.status()).toBe(400)
      for (const path of ["/admin/staff", "/admin/me"]) {
        const text = await (await request.get(path, { headers: owner })).text()
        expect(text, `${path} must not carry a password or hash`).not.toMatch(/password|passwd|hash|argon|secret/i)
      }
    })
  })

  test("a very long password is refused, not hashed for ever", async ({ request }) => {
    const answer = await signIn(request, strangerEmail(), "x".repeat(10_000))
    expect(answer.status()).toBe(400)
  })
})

test.describe("ending sessions", () => {
  test("'sign out everywhere' ends every sign-in of that person and nobody else's", async ({ request }) => {
    await withStaff(request, "cashier", async (a) => {
      await withStaff(request, "cashier", async (b) => {
        const a1 = bearer((await (await signIn(request, a.email, a.password)).json()).token)
        const a2 = bearer((await (await signIn(request, a.email, a.password)).json()).token)
        const b1 = bearer((await (await signIn(request, b.email, b.password)).json()).token)
        expect((await request.post("/admin/logout-everywhere", { headers: a1 })).status()).toBe(204)
        expect((await request.get("/admin/me", { headers: a1 })).status()).toBe(401)
        expect((await request.get("/admin/me", { headers: a2 })).status()).toBe(401)
        expect((await request.get("/admin/me", { headers: b1 })).status(), "someone else's sign-in stays").toBe(200)
      })
    })
  })

  test("a login that is switched off cannot sign in, loses its open sessions at once, and looks like a wrong password; switching on again restores it", async ({ request }) => {
    const staff = await newStaff(request, owner, "cashier")
    try {
      const open = bearer((await (await signIn(request, staff.email, staff.password)).json()).token)
      expect((await request.post(`/admin/staff/${staff.id}`, { headers: owner, data: { disabled: true } })).status()).toBe(200)
      expect((await request.get("/admin/me", { headers: open })).status(), "the open session is dead").toBe(401)
      const off = await signIn(request, staff.email, staff.password)
      const unknown = await signIn(request, strangerEmail(), staff.password)
      expect(off.status()).toBe(401)
      expect(await off.json(), "no hint that the account exists but is off").toEqual(await unknown.json())
      expect((await request.post(`/admin/staff/${staff.id}`, { headers: owner, data: { disabled: false } })).status()).toBe(200)
      expect((await signIn(request, staff.email, staff.password)).status(), "switched on again").toBe(200)
    } finally {
      await disableStaff(request, owner, staff.id)
    }
  })

  test("an owner cannot switch off or demote their own login (the shop cannot lock itself out)", async ({ request }) => {
    const me = (await (await request.get("/admin/me", { headers: owner })).json()).staff.id
    const off = await request.post(`/admin/staff/${me}`, { headers: owner, data: { disabled: true } })
    expect(off.status()).toBe(400)
    expect((await off.json()).fields?.[0]?.field).toBe("disabled")
    expect((await request.post(`/admin/staff/${me}`, { headers: owner, data: { role: "cashier" } })).status()).toBe(400)
    expect((await request.get("/admin/me", { headers: owner })).status(), "and still signed in").toBe(200)
  })
})

test.describe("changing a role", () => {
  test("takes effect on the next request, up or down, with no new sign-in", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      const token = bearer((await (await signIn(request, staff.email, staff.password)).json()).token)
      const ownerOnly = () => request.get("/admin/staff", { headers: token })
      expect((await ownerOnly()).status(), "a cashier").toBe(403)
      await request.post(`/admin/staff/${staff.id}`, { headers: owner, data: { role: "owner" } })
      expect((await ownerOnly()).status(), "promoted: the same token now works").toBe(200)
      await request.post(`/admin/staff/${staff.id}`, { headers: owner, data: { role: "cashier" } })
      expect((await ownerOnly()).status(), "demoted: the same token loses it at once").toBe(403)
    })
  })

  test("a role the server does not know is refused, and so is an unknown login", async ({ request }) => {
    await withStaff(request, "cashier", async (staff) => {
      expect((await request.post(`/admin/staff/${staff.id}`, { headers: owner, data: { role: "superadmin" } })).status()).toBe(400)
      expect((await request.get("/admin/staff", { headers: owner })).status()).toBe(200)
    })
    for (const id of ["00000000-0000-0000-0000-000000000000", "not-a-uuid"]) {
      const answer = await request.post(`/admin/staff/${id}`, { headers: owner, data: { disabled: true } })
      expect([400, 404], id).toContain(answer.status())
    }
  })
})
