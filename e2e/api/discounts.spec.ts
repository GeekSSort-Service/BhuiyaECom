// Promotion codes (a "discount" in the admin) and the audit trail of what staff did. The shop has no card payments yet
// (cash on delivery), so these cover the money rules that do exist: a code takes a percent or a fixed amount off the goods,
// never off delivery, is worked out by the server, and is checked again when the order is placed.
import { expect, test } from "@playwright/test"
import { bearer, cancelOrder, createProduct, disableStaff, newStaff, removeProduct, signIn, readyCart, shopper, staffHeaders, storeVariantId, uniqueName } from "./helpers"
import { SHOP } from "./fixtures"

let owner: Record<string, string>
test.beforeEach(() => {
  const staff = staffHeaders()
  test.skip(!staff, "no staff login configured")
  owner = staff as Record<string, string>
})

const newCode = () => `T${uniqueName("c").replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(-8)}${Math.random().toString(36).slice(2, 7).toUpperCase()}`
const key = () => crypto.randomUUID()

async function addCode(request: Parameters<typeof createProduct>[0], data: Record<string, unknown>) {
  const code = (data.code as string | undefined) ?? newCode()
  const answer = await request.post("/admin/discounts", { headers: owner, data: { code, key: key(), ...data } })
  return { code, answer }
}
const removeCode = async (request: Parameters<typeof createProduct>[0], id: string) => {
  await request.delete(`/admin/discounts/${id}`, { headers: owner })
}

test.describe("making a code", () => {
  test("a percent code and a fixed code are saved as typed, and listed", async ({ request }) => {
    const ids: string[] = []
    try {
      const pct = await addCode(request, { kind: "percent", percent: 10, code: `p-${newCode()}`.toLowerCase() })
      expect(pct.answer.status()).toBe(200)
      const made = (await pct.answer.json()).discount
      ids.push(made.id)
      expect(made.code, "kept in capitals, only letters, digits and '-'").toMatch(/^[A-Z0-9-]+$/)
      expect(made).toMatchObject({ kind: "percent", percent: 10, active: true, used: 0 })
      const fixed = await addCode(request, { kind: "fixed", amount_paisa: 5_000 })
      ids.push((await fixed.answer.json()).discount.id)
      const listed = (await (await request.get("/admin/discounts", { headers: owner })).json()).discounts.map((d: { id: string }) => d.id)
      for (const id of ids) expect(listed).toContain(id)
    } finally {
      for (const id of ids) await removeCode(request, id)
    }
  })

  test("pressing 'add' twice with the same key saves one code; the same code with a new key is refused", async ({ request }) => {
    const code = newCode()
    const sameKey = key()
    const body = { code, kind: "percent", percent: 5, key: sameKey }
    const first = await request.post("/admin/discounts", { headers: owner, data: body })
    const id = (await first.json()).discount.id
    try {
      const again = await request.post("/admin/discounts", { headers: owner, data: body })
      expect(again.status()).toBe(200)
      expect((await again.json()).created, "nothing new was saved").toBe(false)
      const clash = await request.post("/admin/discounts", { headers: owner, data: { ...body, key: key() } })
      expect(clash.status()).toBe(422)
      expect((await clash.json()).fields[0].field).toBe("code")
    } finally {
      await removeCode(request, id)
    }
  })

  test("amounts out of range are refused: percent 0 and 91+, negative or zero fixed, unknown kind, no key", async ({ request }) => {
    for (const bad of [
      { kind: "percent", percent: 0 },
      { kind: "percent", percent: 91 },
      { kind: "percent", percent: -5 },
      { kind: "fixed", amount_paisa: -5 },
      { kind: "fixed", amount_paisa: 0 },
      { kind: "bogus", percent: 5 },
      { kind: "percent" },
    ]) {
      const { answer } = await addCode(request, bad)
      expect(answer.status(), JSON.stringify(bad)).toBe(400)
    }
    const noKey = await request.post("/admin/discounts", { headers: owner, data: { code: newCode(), kind: "percent", percent: 5 } })
    expect(noKey.status()).toBe(400)
  })

  test("only an owner may see, make, change or remove codes: not a cashier, not a stranger", async ({ request }) => {
    const { code, answer } = await addCode(request, { kind: "percent", percent: 5 })
    const id = (await answer.json()).discount.id
    const staff = await newStaff(request, owner, "cashier")
    try {
      const token = bearer((await (await signIn(request, staff.email, staff.password)).json()).token)
      for (const headers of [{}, token]) {
        const expected = Object.keys(headers).length ? 403 : 401
        expect((await request.get("/admin/discounts", { headers })).status(), "list").toBe(expected)
        expect((await request.post("/admin/discounts", { headers, data: { code: `X${code}`, kind: "percent", percent: 5, key: key() } })).status(), "make").toBe(expected)
        expect((await request.post(`/admin/discounts/${id}`, { headers, data: { active: false } })).status(), "change").toBe(expected)
        expect((await request.delete(`/admin/discounts/${id}`, { headers })).status(), "remove").toBe(expected)
      }
      const still = (await (await request.get("/admin/discounts", { headers: owner })).json()).discounts.find((d: { id: string }) => d.id === id)
      expect(still?.active, "nothing was changed or removed").toBe(true)
    } finally {
      await disableStaff(request, owner, staff.id)
      await removeCode(request, id)
    }
  })
})

test.describe("using a code in a bag", () => {
  test("a percent code takes its share off the goods only, delivery stays; removing the code restores the price", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 20_000, stock: 5 })
    const { answer } = await addCode(request, { kind: "percent", percent: 10 })
    const discount = (await answer.json()).discount
    try {
      const headers = shopper()
      const cartId = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, headers)
      const applied = await request.post(`/store/carts/${cartId}`, { headers, data: { promo_codes: [discount.code.toLowerCase()] } })
      expect(applied.status(), "any case is accepted").toBe(200)
      const cart = (await applied.json()).cart
      expect(cart.discount_total, "10% of 200").toBe(20)
      expect(cart.total, "180 for goods + delivery").toBe(180 + SHOP.deliveryPaisa / 100)
      const off = await request.post(`/store/carts/${cartId}`, { headers, data: { promo_codes: [] } })
      expect((await off.json()).cart.total).toBe(200 + SHOP.deliveryPaisa / 100)
    } finally {
      await removeCode(request, discount.id)
      await removeProduct(request, owner, product.id)
    }
  })

  test("a fixed code never takes the goods below nothing", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 3_000, stock: 5 })
    const { answer } = await addCode(request, { kind: "fixed", amount_paisa: 1_000_000 })
    const discount = (await answer.json()).discount
    try {
      const headers = shopper()
      const cartId = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, headers)
      const applied = await request.post(`/store/carts/${cartId}`, { headers, data: { promo_codes: [discount.code] } })
      if (applied.status() === 200) {
        const cart = (await applied.json()).cart
        expect(cart.total, "never negative; delivery is still paid").toBeGreaterThanOrEqual(SHOP.deliveryPaisa / 100)
        expect(cart.discount_total).toBeLessThanOrEqual(30)
      } else {
        expect(applied.status(), "or refused with a clear message").toBe(400)
      }
    } finally {
      await removeCode(request, discount.id)
      await removeProduct(request, owner, product.id)
    }
  })

  test("an unknown code, a switched-off code and two different codes are refused and the bag is unchanged", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 10_000, stock: 5 })
    const one = (await (await addCode(request, { kind: "percent", percent: 10 })).answer.json()).discount
    const two = (await (await addCode(request, { kind: "percent", percent: 20 })).answer.json()).discount
    try {
      const headers = shopper()
      const cartId = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, headers)
      const before = (await (await request.get(`/store/carts/${cartId}`, { headers })).json()).cart.total
      const unknown = await request.post(`/store/carts/${cartId}`, { headers, data: { promo_codes: ["NOSUCHCODE999"] } })
      expect(unknown.status()).toBe(400)
      expect((await unknown.json()).message).toMatch(/invalid/i)
      const twoCodes = await request.post(`/store/carts/${cartId}`, { headers, data: { promo_codes: [one.code, two.code] } })
      expect(twoCodes.status()).toBe(400)
      expect((await twoCodes.json()).message).toMatch(/only one/i)
      await request.post(`/admin/discounts/${one.id}`, { headers: owner, data: { active: false } })
      const off = await request.post(`/store/carts/${cartId}`, { headers, data: { promo_codes: [one.code] } })
      expect(off.status(), "a code that was switched off").toBe(400)
      expect((await (await request.get(`/store/carts/${cartId}`, { headers })).json()).cart.total, "the bag did not change").toBe(before)
    } finally {
      await removeCode(request, one.id)
      await removeCode(request, two.id)
      await removeProduct(request, owner, product.id)
    }
  })

  test("a code switched off after it was put on the bag is dropped when the order is placed, and the customer is told", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 10_000, stock: 5 })
    const discount = (await (await addCode(request, { kind: "percent", percent: 50 })).answer.json()).discount
    const headers = shopper()
    let orderId: string | undefined
    try {
      const cartId = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, headers)
      await request.post(`/store/carts/${cartId}`, { headers, data: { promo_codes: [discount.code] } })
      await request.post(`/admin/discounts/${discount.id}`, { headers: owner, data: { active: false } })
      const first = await request.post(`/store/carts/${cartId}/complete`, { headers })
      expect(first.status(), "the first press explains what changed").toBe(400)
      expect((await first.json()).message).toMatch(/invalid now/i)
      const second = await request.post(`/store/carts/${cartId}/complete`, { headers })
      expect(second.status()).toBe(200)
      const order = (await second.json()).order
      orderId = order.id
      expect(order.total, "placed at the full price").toBe(100 + SHOP.deliveryPaisa / 100)
    } finally {
      if (orderId) await cancelOrder(request, owner, orderId)
      await removeCode(request, discount.id)
      await removeProduct(request, owner, product.id)
    }
  })

  test("a code with a use limit of 1 works for the first order only", async ({ request }) => {
    const product = await createProduct(request, owner, { pricePaisa: 10_000, stock: 5 })
    const discount = (await (await addCode(request, { kind: "percent", percent: 10, options: { max_uses: 1 } })).answer.json()).discount
    const orders: string[] = []
    try {
      const a = shopper()
      const cartA = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, a)
      await request.post(`/store/carts/${cartA}`, { headers: a, data: { promo_codes: [discount.code] } })
      const placed = await request.post(`/store/carts/${cartA}/complete`, { headers: a })
      expect(placed.status()).toBe(200)
      orders.push((await placed.json()).order.id)
      const b = shopper()
      const cartB = await readyCart(request, (await storeVariantId(request, product.handle))!, 1, b)
      const second = await request.post(`/store/carts/${cartB}`, { headers: b, data: { promo_codes: [discount.code] } })
      expect(second.status(), "the code is used up").toBe(400)
    } finally {
      for (const id of orders) await cancelOrder(request, owner, id)
      await removeCode(request, discount.id)
      await removeProduct(request, owner, product.id)
    }
  })
})

test.describe("the audit trail", () => {
  test("adding, changing and removing a login is written down with who did it", async ({ request }) => {
    const email = `${uniqueName("audit").replace(/ /g, "-")}@example.com`
    const made = await request.post("/admin/staff", { headers: owner, data: { name: "Api Test audit", email, role: "cashier" } })
    const id = (await made.json()).staff.id
    await request.post(`/admin/staff/${id}`, { headers: owner, data: { disabled: true } })
    const trail = (await (await request.get(`/admin/history?q=${encodeURIComponent(email)}&limit=10`, { headers: owner })).json()).items as Array<Record<string, string>>
    const kinds = trail.map((e) => e.kind)
    expect(kinds).toEqual(expect.arrayContaining(["staff.add", "staff.change"]))
    for (const entry of trail) {
      expect(entry.by, "every entry names the person").toBeTruthy()
      expect(Date.parse(entry.created_at), "and has a time").not.toBeNaN()
      expect(JSON.stringify(entry), "and never a password").not.toMatch(/password|hash/i)
    }
  })

  test("a new password set for someone is written down, without the password", async ({ request }) => {
    const email = `${uniqueName("audit").replace(/ /g, "-")}@example.com`
    const made = await request.post("/admin/staff", { headers: owner, data: { name: "Api Test audit", email, role: "cashier" } })
    const id = (await made.json()).staff.id
    const fresh = (await (await request.post(`/admin/staff/${id}/password`, { headers: owner })).json()).password as string
    await request.post(`/admin/staff/${id}`, { headers: owner, data: { disabled: true } })
    const text = await (await request.get(`/admin/history?q=${encodeURIComponent(email)}&limit=20`, { headers: owner })).text()
    expect(text).not.toContain(fresh)
    expect((JSON.parse(text).items as Array<{ title: string }>).some((e) => /password/i.test(e.title)), "the reset itself is listed").toBe(true)
  })

  test("only an owner can read it, and it can be searched", async ({ request }) => {
    expect((await request.get("/admin/history", { headers: {} })).status()).toBe(401)
    const none = await request.get(`/admin/history?q=${encodeURIComponent("no-such-thing-" + Date.now())}`, { headers: owner })
    expect(none.status()).toBe(200)
    expect((await none.json()).items).toEqual([])
  })
})
