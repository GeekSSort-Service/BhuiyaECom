import "server-only"
import { StoreApiError } from "./errors"

// The only door from the storefront's server code to the Rust store API. It goes straight to the server inside the
// network, not through nginx: through nginx every page render would look like one visitor and hit the per-address limit.
// Nothing is read at import time (`next build` has no .env); the key never leaves the server.

const RETRY_ON = new Set([502, 503, 504])
const TIMEOUT_MS = 8_000

export type StoreCall = {
  /** The shopper's address, so the server's per-address limits (orders, tracking) count shoppers, not this app. */
  clientIp?: string
  /** Extra headers for one call (the order page sends the cart id it remembered). They never replace the key or the address. */
  headers?: Record<string, string>
  /** For tests. */
  fetchImpl?: typeof fetch
}

function baseUrl() {
  return process.env.API_INTERNAL_URL || `http://localhost:${process.env.API_PORT || "9100"}`
}

function publishableKey() {
  const key = process.env.PUBLISHABLE_KEY
  if (!key) throw new Error("PUBLISHABLE_KEY is not set: the storefront cannot call the store API without it")
  return key
}

async function attempt(method: string, path: string, body: unknown, call: StoreCall): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { ...call.headers, accept: "application/json", "x-publishable-api-key": publishableKey() }
  if (call.clientIp) headers["x-forwarded-for"] = call.clientIp
  if (body !== undefined) headers["content-type"] = "application/json"
  let answer: Response
  try {
    answer = await (call.fetchImpl ?? fetch)(`${baseUrl()}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch {
    return { status: 0, body: null }
  }
  const text = await answer.text()
  try {
    return { status: answer.status, body: text ? JSON.parse(text) : null }
  } catch {
    // a page from a proxy, not from the API: a good status with such a body is still a failure
    return { status: answer.ok ? 502 : answer.status, body: null }
  }
}

async function send<T>(method: string, path: string, body: unknown, call: StoreCall): Promise<T> {
  let result = await attempt(method, path, body, call)
  // a read may be repeated once; a write never (an order must not be placed twice)
  if (method === "GET" && (result.status === 0 || RETRY_ON.has(result.status))) result = await attempt(method, path, body, call)
  if (result.status < 200 || result.status >= 300) throw new StoreApiError(result.status, result.body)
  return result.body as T
}

export const storeGet = <T>(path: string, call: StoreCall = {}) => send<T>("GET", path, undefined, call)
export const storePost = <T>(path: string, body: unknown, call: StoreCall = {}) => send<T>("POST", path, body, call)
export const storeDelete = <T>(path: string, call: StoreCall = {}) => send<T>("DELETE", path, undefined, call)
