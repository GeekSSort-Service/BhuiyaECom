// Shared pieces of the API tests: the staff token kept by setup.ts, the store header, and builders for test data.
// Everything the tests create is named "apitest ..." and removed by the test that made it.
import { existsSync, readFileSync } from "node:fs"
import type { APIRequestContext } from "@playwright/test"
import { SHOP } from "./fixtures"

export const TOKEN_FILE = "test-results/api-token.json"
export const KEY = process.env.PUBLISHABLE_KEY ?? "pk_local_development"
export const storeHeaders = { "x-publishable-api-key": KEY }

/**
 * A shopper with an address of their own. The server limits orders per client address (20 in 10 minutes), and these tests
 * call it directly, so it trusts the forwarding header like it does from nginx. Each test (or each shopper in a test) gets
 * a fresh address from the 198.18.0.0/15 range that is set aside for tests, so tests do not use up one shared limit.
 */
export function shopper(): Record<string, string> {
  const ip = `198.${18 + Math.floor(Math.random() * 2)}.${Math.floor(Math.random() * 256)}.${1 + Math.floor(Math.random() * 254)}`
  return { ...storeHeaders, "x-forwarded-for": ip }
}

/** The owner's Authorization header, or undefined when no staff login is configured (the tests then skip). */
export function staffHeaders(): Record<string, string> | undefined {
  if (!existsSync(TOKEN_FILE)) return undefined
  const { token } = JSON.parse(readFileSync(TOKEN_FILE, "utf8")) as { token?: string }
  return token ? { authorization: `Bearer ${token}` } : undefined
}

let counter = 0
/** A name no other run uses, so tests never meet each other's data. */
export const uniqueName = (what: string) => `apitest ${what} ${Date.now().toString(36)}${(counter++).toString(36)}`

export type TestProduct = { id: string; handle: string; variantId: string; storeVariantId: string }

type NewProduct = { title?: string; status?: "draft" | "published"; pricePaisa?: number; stock?: number | null; categoryIds?: string[] }

/** A product with one variant, made through the admin API. */
export async function createProduct(request: APIRequestContext, staff: Record<string, string>, options: NewProduct = {}) {
  const answer = await request.post("/admin/products", {
    headers: staff,
    data: {
      title: options.title ?? uniqueName("product"),
      status: options.status ?? "published",
      category_ids: options.categoryIds ?? [],
      variants: [{ title: "one", price_paisa: options.pricePaisa ?? 10_000, stock: options.stock === undefined ? 10 : options.stock }],
    },
  })
  if (answer.status() !== 200) throw new Error(`could not create the test product: ${answer.status()} ${await answer.text()}`)
  const { product } = await answer.json()
  return { id: product.id as string, handle: product.handle as string, variantId: product.variants[0].id as string }
}

/** The id the shop's pages use for a variant (the admin and the store spell the same variant differently). */
export async function storeVariantId(request: APIRequestContext, handle: string) {
  const answer = await request.get(`/store/products?handle=${encodeURIComponent(handle)}`, { headers: storeHeaders })
  const { products } = await answer.json()
  return products[0]?.variants[0]?.id as string | undefined
}

export async function removeProduct(request: APIRequestContext, staff: Record<string, string>, id: string) {
  // a product that has been sold cannot be deleted: hide it instead
  const gone = await request.delete(`/admin/products/${id}`, { headers: staff })
  if (gone.status() >= 300) await request.post(`/admin/products/${id}`, { headers: staff, data: { status: "draft" } })
}

/** Puts a cart together as a shopper would: with a delivery address, ready for `complete`. */
export async function readyCart(request: APIRequestContext, variantId: string, quantity = 1, headers: Record<string, string> = storeHeaders) {
  const made = await request.post("/store/carts", { headers, data: { region_id: SHOP.regionId, items: [{ variant_id: variantId, quantity }] } })
  if (made.status() !== 200) throw new Error(`could not make a cart: ${made.status()} ${await made.text()}`)
  const id = (await made.json()).cart.id as string
  await request.post(`/store/carts/${id}`, { headers, data: { shipping_address: SHOP.address } })
  await request.post(`/store/carts/${id}/shipping-methods`, { headers, data: { option_id: SHOP.shippingOptionId } })
  return id
}

/** Cancels an order so the stock it holds is free again. */
export async function cancelOrder(request: APIRequestContext, staff: Record<string, string>, id: string) {
  await request.post(`/admin/orders/${id}/cancel`, { headers: staff, data: {} })
}
