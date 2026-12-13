import { beforeEach, describe, expect, it, vi } from "vitest"

const jar = vi.hoisted(() => ({ store: new Map<string, string>(), sets: [] as unknown[][] }))
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.store.has(name) ? { name, value: jar.store.get(name) } : undefined),
    set: (...args: unknown[]) => { jar.sets.push(args); jar.store.set(args[0] as string, (args[1] as string) ?? "") },
    delete: (name: string) => jar.store.delete(name),
  }),
}))

import { BAG_COOKIE, cookieSession, isCartId } from "./session"

const CART = "cart_" + "ab12".repeat(16)

describe("isCartId", () => {
  it("accepts only the server's cart id shape, so a made-up cookie never reaches the API", () => {
    expect(isCartId(CART)).toBe(true)
    for (const bad of ["", "cart_x", CART + "0", CART.toUpperCase(), "../etc/passwd", "cart_" + "g".repeat(64), undefined, null]) expect(isCartId(bad as never)).toBe(false)
  })
})

describe("cookieSession", () => {
  beforeEach(() => {
    jar.store.clear()
    jar.sets.length = 0
  })

  it("has no cart before one is made", async () => {
    expect(await cookieSession.get()).toBeNull()
  })

  it("remembers a cart id in a private, 7-day, same-site cookie", async () => {
    await cookieSession.set(CART)
    expect(await cookieSession.get()).toBe(CART)
    expect(jar.sets[0][0]).toBe(BAG_COOKIE)
    expect(jar.sets[0][2]).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24 * 7 })
  })

  it("ignores a cookie that is not a cart id", async () => {
    jar.store.set(BAG_COOKIE, "something else")
    expect(await cookieSession.get()).toBeNull()
  })

  it("forgets the cart", async () => {
    await cookieSession.set(CART)
    await cookieSession.clear()
    expect(await cookieSession.get()).toBeNull()
  })
})
