// Bad input must always get a clear 4xx in the standard error shape: never a 500, a stack trace, or a hang.
import { expect, test } from "@playwright/test"
import { staffHeaders, storeHeaders } from "./helpers"

const errorShape = expect.objectContaining({ type: expect.any(String), message: expect.any(String) })

const nasty = [
  "' OR 1=1--",
  "'; DROP TABLE products; --",
  "\" OR \"\"=\"",
  "%27%20OR%201%3D1",
  "<script>alert(1)</script>",
  "{{7*7}}",
  "${7*7}",
  "../../etc/passwd",
  "%00",
  "a".repeat(5_000),
  "😀 ünïcödé 日本語",
  "100%",
  "_%",
]

test.describe("a read with hostile text never breaks", () => {
  for (const [name, path] of [
    ["the product list, by handle", (v: string) => `/store/products?handle=${encodeURIComponent(v)}`],
    ["the product list, by search text", (v: string) => `/store/products?q=${encodeURIComponent(v)}`],
    ["the category list", (v: string) => `/store/product-categories?handle=${encodeURIComponent(v)}`],
    ["a cart id in the path", (v: string) => `/store/carts/${encodeURIComponent(v.slice(0, 200))}`],
    ["the blog by slug", (v: string) => `/store/blog-posts/${encodeURIComponent(v.slice(0, 200))}`],
  ] as const) {
    test(name, async ({ request }) => {
      for (const text of nasty) {
        const answer = await request.get(path(text), { headers: storeHeaders })
        expect(answer.status(), `${name} with ${text.slice(0, 30)}`).toBeLessThan(500)
        expect(answer.headers()["content-type"] ?? "", text.slice(0, 30)).toMatch(/json/)
        if (answer.status() >= 400) expect(await answer.json()).toEqual(errorShape)
      }
    })
  }

  test("hostile text in a product title is stored as text and handed back unchanged and quoted by JSON", async ({ request }) => {
    const staff = staffHeaders()
    test.skip(!staff, "no staff login configured")
    const title = `apitest <img src=x onerror=alert(1)> ' OR 1=1-- ${Date.now()}`
    const made = await request.post("/admin/products", { headers: staff, data: { title, variants: [{ title: "u", price_paisa: 100 }] } })
    expect(made.status()).toBe(200)
    const { product } = await made.json()
    try {
      expect(product.title, "no part of the text was run as SQL or lost").toContain("OR 1=1--")
      expect(product.handle, "the address made from it is safe to put in a link").toMatch(/^[a-z0-9-]+$/)
    } finally {
      await request.delete(`/admin/products/${product.id}`, { headers: staff })
    }
  })
})

test.describe("a broken request gets a clear 4xx", () => {
  const staff = () => staffHeaders()

  test("bad JSON, the wrong content type, and a body that is too big", async ({ request }) => {
    const headers = staff()
    test.skip(!headers, "no staff login configured")
    const asText = (data: string, contentType: string) => request.post("/admin/categories", { headers: { ...headers, "content-type": contentType }, data })
    for (const [what, answer] of [
      ["broken JSON", await asText("{not json", "application/json")],
      ["an empty body", await asText("", "application/json")],
      ["a form instead of JSON", await asText("name=x", "application/x-www-form-urlencoded")],
      ["text instead of JSON", await asText("hello", "text/plain")],
      ["a 3 MB body", await asText(JSON.stringify({ name: "a".repeat(3_000_000) }), "application/json")],
    ] as const) {
      expect(answer.status(), what).toBeGreaterThanOrEqual(400)
      expect(answer.status(), what).toBeLessThan(500)
      expect(await answer.json(), what).toEqual(errorShape)
    }
  })

  test("an unknown path is a JSON 404 and a wrong method is a 405, with nothing about the machine in them", async ({ request }) => {
    const missing = await request.get("/store/nope-not-here", { headers: storeHeaders })
    expect(missing.status()).toBe(404)
    expect(await missing.json()).toEqual(errorShape)
    const wrong = await request.delete("/health")
    expect(wrong.status()).toBe(405)
    for (const answer of [missing, wrong]) {
      const text = await answer.text()
      expect(text).not.toMatch(/panicked|stack|backtrace|\/Users\/|\.rs:\d+|sqlx|postgres(ql)?:\/\//i)
      expect(answer.headers()["server"] ?? "").not.toMatch(/\d/)
      expect(answer.headers()["x-powered-by"]).toBeUndefined()
    }
  })

  test("a product page asked for with the wrong type of id is an error, never a crash", async ({ request }) => {
    const headers = staff()
    test.skip(!headers, "no staff login configured")
    for (const id of ["not-a-uuid", "0", "-1", "%00", "x".repeat(300), "1e999"]) {
      const answer = await request.get(`/admin/products/${encodeURIComponent(id)}`, { headers })
      expect([400, 404], id.slice(0, 20)).toContain(answer.status())
    }
  })
})

test.describe("browsers from other sites", () => {
  test("a page on another site is not allowed to read the admin API", async ({ request }) => {
    const answer = await request.fetch("/admin/me", { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "GET", "access-control-request-headers": "authorization" } })
    const allowed = answer.headers()["access-control-allow-origin"]
    expect(allowed, "the origin must not be echoed back, and never *").not.toBe("https://evil.example")
    expect(allowed).not.toBe("*")
  })

  test("the shop's own origin is allowed", async ({ request }) => {
    const answer = await request.fetch("/admin/me", { method: "OPTIONS", headers: { origin: "http://localhost:8088", "access-control-request-method": "GET", "access-control-request-headers": "authorization" } })
    expect(answer.headers()["access-control-allow-origin"]).toBe("http://localhost:8088")
  })
})
