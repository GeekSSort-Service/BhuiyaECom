// Talking to the server. Types come from the server's own description (`pnpm server:openapi` rewrites the description).
import type { components } from "./api-types"
import { fileNameFrom, saveBlob } from "./logic/download"
import type { FieldProblem } from "./logic/fields"

export type Schemas = components["schemas"]

// The monolith serves the admin API from the same origin, under /api (src/app/api). Set NEXT_PUBLIC_API_URL to point elsewhere.
const API = process.env.NEXT_PUBLIC_API_URL ?? "/api"

// Kept only while the browser tab is open: this may be a shared computer.
const TOKEN = "shop-admin-token"
export const token = {
  get: () => sessionStorage.getItem(TOKEN),
  set: (value: string) => sessionStorage.setItem(TOKEN, value),
  clear: () => sessionStorage.removeItem(TOKEN),
}

/** Fired when an order was confirmed or cancelled, so that counts shown elsewhere are looked up again. */
export const ORDERS_CHANGED = "shop-admin-orders-changed"

/** Fired when the server says the sign-in is no longer good. */
export const SIGNED_OUT = "shop-admin-signed-out"

/** A refusal from the server: its message, and the boxes it names as wrong (empty when it names none). */
export class Refused extends Error {
  readonly fields: FieldProblem[]
  constructor(message: string, fields: FieldProblem[] = []) {
    super(message)
    this.fields = fields
  }
}

/** The named boxes in a refusal, only those that look right. */
function fieldsOf(answer: unknown): FieldProblem[] {
  const fields = (answer as { fields?: unknown } | null)?.fields
  if (!Array.isArray(fields)) return []
  return fields.filter((f): f is FieldProblem => typeof f?.field === "string" && typeof f?.message === "string")
}

async function send<T>(method: string, path: string, body?: BodyInit, type?: string, waitMs = 30_000): Promise<T> {
  const headers: Record<string, string> = {}
  const held = token.get()
  if (held) headers.authorization = `Bearer ${held}`
  if (type) headers["content-type"] = type

  let response: Response
  try {
    response = await fetch(`${API}${path}`, { method, headers, body, signal: AbortSignal.timeout(waitMs) })
  } catch {
    throw new Error("Could not reach the server. Check the connection and try again.")
  }
  if (response.status === 401 && path !== "/admin/login") {
    token.clear()
    window.dispatchEvent(new Event(SIGNED_OUT))
  }
  const answer = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) throw new Refused(answer?.message ?? `The server answered ${response.status}`, fieldsOf(answer))
  return answer as T
}

export const get = <T>(path: string) => send<T>("GET", path)
export const post = <T>(path: string, body: object = {}) => send<T>("POST", path, JSON.stringify(body), "application/json")
/** DELETE; most answer nothing, some say what they did. */
export const remove = <T = null>(path: string) => send<T>("DELETE", path)
/** A products file, sent as it is (the server reads the CSV). Up to 20 MB, so it may take a while on a slow line. */
export const sendCsv = <T>(path: string, file: Blob) => send<T>("POST", path, file, "text/csv", 180_000)
export const upload = (photo: Blob) => send<Schemas["Uploaded"]>("POST", "/admin/uploads", photo, "application/octet-stream")
/** A video (up to 50 MB) as a form; the browser sets the form's own content type. Waits up to 10 minutes: a slow line is slow. */
export const uploadVideo = (video: File) => {
  const form = new FormData()
  form.append("video", video)
  return send<Schemas["Uploaded"]>("POST", "/admin/uploads/video", form, undefined, 600_000)
}

/** Fetches a file the server makes (Excel or CSV) with the sign-in, and saves it under the name the server gives. */
export async function download(path: string, fallback: string): Promise<string> {
  const headers: Record<string, string> = {}
  const held = token.get()
  if (held) headers.authorization = `Bearer ${held}`
  let response: Response
  try {
    // a year of orders can take a while to put together
    response = await fetch(`${API}${path}`, { headers, signal: AbortSignal.timeout(120_000) })
  } catch {
    throw new Error("Could not reach the server. Check the connection and try again.")
  }
  if (response.status === 401) {
    token.clear()
    window.dispatchEvent(new Event(SIGNED_OUT))
  }
  if (!response.ok) {
    const answer = await response.json().catch(() => null)
    throw new Error(answer?.message ?? `The server answered ${response.status}`)
  }
  const name = fileNameFrom(response.headers.get("content-disposition"), fallback)
  saveBlob(await response.blob(), name)
  return name
}
