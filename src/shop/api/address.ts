import "server-only"
import { headers } from "next/headers"

/** The visitor's address as nginx saw it, to pass on to the store API (its limits count shoppers, not this app). */
export async function shopperAddress(): Promise<string | undefined> {
  const incoming = await headers()
  const first = (incoming.get("x-forwarded-for") ?? incoming.get("x-real-ip") ?? "").split(",")[0].trim()
  // only what looks like an address is passed on: nothing else may ever travel in a header
  return /^[0-9a-fA-F:.]{3,45}$/.test(first) ? first : undefined
}
