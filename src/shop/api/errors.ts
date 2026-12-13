// What went wrong in a call to the store API, in words the shop acts on. This is the ONLY file that reads the server's message
// text: when the API is replaced (docs/png-conversion-plan.md) this is where the new answers are mapped.

export type ErrorKind = "cart_gone" | "out_of_stock" | "rate_limited" | "not_found" | "invalid" | "unavailable"

/** `status` 0 means no answer at all (the connection failed or timed out). */
export function classifyApiError(status: number, body: unknown): ErrorKind {
  if (status === 0 || status >= 500) return "unavailable"
  if (status === 429) return "rate_limited"
  const message = messageOf(body)
  // our own setup is wrong, the shopper cannot fix it
  if (/publishable key/i.test(message)) return "unavailable"
  // only these two answers mean the bag is gone; a timeout or a 5xx never does (the shopper's bag must not be replaced)
  if (/already completed/i.test(message) || (status === 404 && /cart not found/i.test(message))) return "cart_gone"
  if (/inventory|out of stock|no longer available/i.test(message)) return "out_of_stock"
  if (status === 404) return "not_found"
  return "invalid"
}

export function messageOf(body: unknown): string {
  if (body && typeof body === "object" && "message" in body && typeof body.message === "string") return body.message
  return ""
}

/** A refusal or failure from the store API. `message` is the server's own text (safe to show for `invalid`). */
export class StoreApiError extends Error {
  readonly kind: ErrorKind
  readonly status: number
  constructor(status: number, body: unknown) {
    super(messageOf(body) || `The store API answered ${status}`)
    this.name = "StoreApiError"
    this.status = status
    this.kind = classifyApiError(status, body)
  }
}
