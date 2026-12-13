import "server-only"
import { cookies } from "next/headers"

export const BAG_COOKIE = "bx_bag"
const WEEK = 60 * 60 * 24 * 7
const CART_ID = /^cart_[0-9a-f]{64}$/

/** The server's cart id shape. A cookie is the browser's to change, so anything else never reaches the API. */
export const isCartId = (value: unknown): value is string => typeof value === "string" && CART_ID.test(value)

/** Where the shop remembers which cart is the shopper's. A cart expires on the server 7 days after its last change, like the cookie. */
export type BagSession = { get(): Promise<string | null>; set(id: string): Promise<void>; clear(): Promise<void> }

export const cookieSession: BagSession = {
  async get() {
    const value = (await cookies()).get(BAG_COOKIE)?.value
    return isCartId(value) ? value : null
  },
  async set(id) {
    // private to the server (httpOnly: no script can read it), sent only with the shop's own requests (sameSite)
    ;(await cookies()).set(BAG_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: WEEK })
  },
  async clear() {
    ;(await cookies()).delete(BAG_COOKIE)
  },
}
