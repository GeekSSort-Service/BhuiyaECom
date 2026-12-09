// The language of the admin screens (spec/08 §1.7): English or Bangla, one at a time for every screen. No library.
//
// A text is looked up by its English words, so anything not translated yet simply shows in English. The Bangla lives in
// `bn/<area>.ts`, one file per screen or area; every file there is picked up on its own (no list to edit). How to add
// Bangla to a screen: README.md beside this file.
//
// The choice is the shop's: the owner sets it in Settings → Appearance and the server keeps it (`/admin/language`).
// A copy is kept in this browser so the next visit starts in the right language before the server answers.

import { Fragment, useSyncExternalStore, type ReactNode } from "react"
import type { Dict } from "./types"

export type Lang = "en" | "bn"
export type { Dict }

/** This browser's copy of the shop's choice. index.html reads it too, for `<html lang>` before the first paint. */
export const LANG_KEY = "shop-admin-lang"

const COMMON = "common"

// every `bn/*.ts` file, by its name: `bn/orders.ts` is the area "orders" (listed in bn/index.ts)
import { AREAS } from "./bn"

/** Every area, read by `t` from shared pieces: common first, then the others by name; the first one that has a text wins. */
const EVERYWHERE: Dict = Object.assign(
  {},
  ...Object.keys(AREAS)
    .filter((area) => area !== COMMON)
    .sort()
    .reverse()
    .map((area) => AREAS[area]),
  AREAS[COMMON],
)

/** The areas there are, and their words: for the tests. */
export const dictionaries = (): Readonly<Record<string, Dict>> => AREAS

function cached(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === "bn" ? "bn" : "en"
  } catch {
    return "en"
  }
}

let current: Lang = cached()
const listeners = new Set<() => void>()

export const getLang = (): Lang => current

/** Switches every screen at once (it does not tell the server: see `saveLanguage` in `sync.ts`). */
export function setLang(lang: Lang) {
  try {
    localStorage.setItem(LANG_KEY, lang)
  } catch {
    // a private window: it holds until the tab is closed
  }
  if (typeof document !== "undefined") document.documentElement.lang = lang
  if (lang === current) return
  current = lang
  for (const listener of listeners) listener()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** The language now, and a new render whenever it changes. `App` uses it, so every screen follows. */
export const useLang = (): Lang => useSyncExternalStore(subscribe, getLang, getLang)

/* ── digits and dates ─────────────────────────────────────────────────── */

const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯"

/** In Bangla, `1,02,640` → `১,০২,৬৪০`; in English unchanged. For reading only: never for a box that is typed back,
 * a phone number, an order number, a barcode or a file. */
export const digits = (text: string): string =>
  current === "bn" ? text.replace(/[0-9]/g, (d) => BANGLA_DIGITS.charAt(Number(d))) : text

/** A count for reading: `12` or `১২`. */
export const num = (n: number): string => digits(String(n))

/** For `toLocaleString`: `en-GB` or `bn-BD` (Bangla month and day names, Bangla digits). */
export const locale = (): string => (current === "bn" ? "bn-BD" : "en-GB")

/** A moment for reading, in Dhaka time: `when(order.created_at, { day: "numeric", month: "short" })` → `30 Nov` or `৩০ নভে`. */
export const when = (at: string | Date, options: Intl.DateTimeFormatOptions): string =>
  new Date(at).toLocaleString(locale(), { timeZone: "Asia/Dhaka", ...options })

/* ── words ────────────────────────────────────────────────────────────── */

export type Vars = Record<string, string | number>

const missing = new Set<string>()

/** The English texts asked for in Bangla that have no Bangla yet (in the browser console: `shopAdminUntranslated()`). */
export const untranslated = (): string[] => [...missing].sort()
if (typeof window !== "undefined") (window as unknown as Record<string, unknown>).shopAdminUntranslated = untranslated

function lookup(area: string | null, english: string): string {
  if (current === "en") return english
  const found = (area ? AREAS[area]?.[english] : undefined) ?? AREAS[COMMON]?.[english] ?? EVERYWHERE[english]
  if (found === undefined) {
    missing.add(english)
    return english
  }
  return found
}

/** A whole message that may have Bangla (a refusal from the server, a notice): its Bangla if a file has it, else as it
 * came. Not counted as untranslated: most such messages are sentences made on the spot. */
export const known = (text: string): string => (current === "en" ? text : (AREAS[COMMON]?.[text] ?? EVERYWHERE[text] ?? text))

/** `{n}` and the like, filled in; a number gets the language's digits. A placeholder with no value stays as it is. */
export const fill = (template: string, vars: Vars = {}): string =>
  template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = vars[name]
    return value === undefined ? whole : typeof value === "number" ? num(value) : value
  })

export type Words = {
  /** `t("Save")`, `t("{n} orders waiting", { n: 3 })`. */
  (english: string, vars?: Vars): string
  /** One for 1 and another for the rest: `t.count(n, "{n} order", "{n} orders")`. Both English texts get Bangla. */
  count: (n: number, one: string, many: string, vars?: Vars) => string
  /** A sentence with a piece of the page in it: `t.node("Signed in until {time}", { time: <strong>…</strong> })`. */
  node: (english: string, vars: Record<string, ReactNode>) => ReactNode
}

function wordsOf(area: string | null): Words {
  const say = (english: string, vars?: Vars) => fill(lookup(area, english), vars)
  return Object.assign(say, {
    count: (n: number, one: string, many: string, vars?: Vars) => say(n === 1 ? one : many, { ...vars, n }),
    node: (english: string, vars: Record<string, ReactNode>) => {
      const pieces = lookup(area, english).split(/\{(\w+)\}/g)
      // odd pieces are the names of the placeholders
      return pieces.map((piece, i) => (
        <Fragment key={i}>{i % 2 === 0 ? piece : piece in vars ? vars[piece] : `{${piece}}`}</Fragment>
      ))
    },
  })
}

/** For shared pieces (the kit, the shell): common words first, then any area's. */
export const t: Words = wordsOf(null)

/** For one screen: its own file `bn/<area>.ts` first, then common, then any area's. At the top of the screen's file:
 * `const t = words("orders")`. Two screens may say the same English differently; each keeps its own. */
export const words = (area: string): Words => wordsOf(area)
