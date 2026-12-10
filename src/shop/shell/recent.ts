// "Recently viewed": the last products this browser opened, in localStorage under `bx_recent` (newest first, at most 12, one
// entry per product). Privacy (RULES 8): only what a product card shows (handle, title, price, picture), nothing about the
// shopper; it never leaves the device. Every read and write survives blocked storage, a full quota and broken data, and
// is a no-op on the server. Same-tab listeners hear a "bx-recent" event; other tabs hear the browser's "storage" event.
import type { CardData } from "@/shop/catalogue/card"

export const RECENT_KEY = "bx_recent"
export const RECENT_EVENT = "bx-recent"
export const MAX_RECENT = 12

export type RecentItem = Pick<CardData, "handle" | "title" | "imageUrl" | "priceMinor" | "wasMinor" | "currencyCode" | "fromPrice">

/** The browser's localStorage, or null on the server or when touching it throws (some privacy modes). */
export function browserStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage
  } catch {
    return null
  }
}

export function toRecent(card: RecentItem): RecentItem {
  const { handle, title, imageUrl, priceMinor, wasMinor, currencyCode, fromPrice } = card
  return { handle, title, imageUrl, priceMinor, wasMinor, currencyCode, fromPrice }
}

const isItem = (v: unknown): v is RecentItem => {
  if (typeof v !== "object" || v === null) return false
  const o = v as Record<string, unknown>
  return (
    typeof o.handle === "string" && o.handle !== "" && typeof o.title === "string" && (o.imageUrl === null || typeof o.imageUrl === "string") &&
    Number.isSafeInteger(o.priceMinor) && (o.wasMinor === null || Number.isSafeInteger(o.wasMinor)) &&
    typeof o.currencyCode === "string" && typeof o.fromPrice === "boolean"
  )
}

/** The raw stored text ("" when none or unreadable): a cheap, stable snapshot for useSyncExternalStore. */
export function readRaw(storage: Storage | null = browserStorage()): string {
  try {
    return storage?.getItem(RECENT_KEY) ?? ""
  } catch {
    return ""
  }
}

export function parseRecent(raw: string): RecentItem[] {
  if (!raw) return []
  try {
    const data: unknown = JSON.parse(raw)
    return Array.isArray(data) ? data.filter(isItem).slice(0, MAX_RECENT).map(toRecent) : []
  } catch {
    return []
  }
}

export const readRecent = (storage: Storage | null = browserStorage()) => parseRecent(readRaw(storage))

function write(storage: Storage | null, items: RecentItem[] | null) {
  if (!storage) return
  try {
    if (items) storage.setItem(RECENT_KEY, JSON.stringify(items))
    else storage.removeItem(RECENT_KEY)
  } catch {
    // blocked or full: the list is a convenience, so it simply is not kept
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(RECENT_EVENT))
}

export function recordRecent(item: RecentItem, storage: Storage | null = browserStorage()) {
  const rest = readRecent(storage).filter((i) => i.handle !== item.handle)
  write(storage, [toRecent(item), ...rest].slice(0, MAX_RECENT))
}

export const clearRecent = (storage: Storage | null = browserStorage()) => write(storage, null)
