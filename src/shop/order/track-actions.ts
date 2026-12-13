"use server"

import { shopperAddress } from "@/shop/api/address"
import { createTrackService } from "./track-service"
import type { TrackResult } from "./types"

// A Server Action is a public endpoint: the browser can send anything. Two short texts or nothing.
const text = (value: unknown, max: number): string | null => (typeof value === "string" && value.length <= max ? value.trim() : null)

export async function trackOrderAction(input: unknown): Promise<TrackResult> {
  const v = input && typeof input === "object" ? (input as Record<string, unknown>) : {}
  const orderNumber = text(v.orderNumber, 20)
  const phone = text(v.phone, 40)
  if (orderNumber === null || phone === null) return { kind: "error" }
  return createTrackService({ clientIp: await shopperAddress() }).track({ orderNumber, phone })
}
