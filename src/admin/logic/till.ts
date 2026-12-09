// The till's sums as the screen shows them before the sale is sent. The server works every amount out again and its
// answer is what is sold (CLAUDE.md rule 2); these only have to agree with it to the paisa in the usual cases.
// Amounts are whole paisa; a rate is hundredths of a percent (15% is 1500).

import { westernDigits } from "./digits"

export type TillLine = { price: number; quantity: number; rate: number; off: number }
export type TillTax = { on: boolean; included: boolean }

/** `amount × top ÷ bottom` to the nearest paisa, half up, like the server's one rounding rule. */
const share = (amount: number, top: number, bottom: number) => (bottom <= 0 ? 0 : Math.floor((2 * amount * top + bottom) / (2 * bottom)))

/** The tax in (or on top of) a line costing `total`. */
export function lineTax(total: number, rate: number, included: boolean): number {
  if (rate === 0) return 0
  return share(total, rate, included ? 10_000 + rate : 10_000)
}

export type Preview = { items: number; saving: number; tax: number; payable: number }

/** What the customer pays: shelf prices, less every discount, with tax added when it is not inside the prices. */
export function preview(lines: TillLine[], billOff: number, tax: TillTax): Preview {
  const items = lines.reduce((sum, l) => sum + l.price * l.quantity, 0)
  const saving = billOff + lines.reduce((sum, l) => sum + l.off, 0)
  const included = !tax.on || tax.included
  // what each line costs the customer before the bill's discount
  const gross = lines.map((l) => {
    const total = l.price * l.quantity
    return (included ? total : total + lineTax(total, l.rate, false)) - l.off
  })
  const worth = gross.reduce((a, b) => a + b, 0)
  let left = billOff
  let taxSum = 0
  lines.forEach((l, i) => {
    const part = i === lines.length - 1 ? left : Math.min(left, share(billOff, gross[i]!, worth))
    left -= part
    const pays = gross[i]! - part
    // the tax inside what this line costs the customer now
    taxSum += lineTax(pays, l.rate, true)
  })
  const payable = Math.max(0, worth - billOff)
  return { items, saving, tax: tax.on ? taxSum : 0, payable }
}

/** The most a login with a limit of `percent` may take off: whole taka, rounded down. `null`: no limit. */
export function mostOff(items: number, percent: number | null): number {
  if (percent === null) return items
  return Math.floor((items * percent) / 10_000) * 100
}

/** The amounts a customer is likely to hand over: exact, then the next ৳100, ৳500 and ৳1000. */
export function quickCash(payable: number): number[] {
  if (payable <= 0) return []
  const up = (step: number) => Math.ceil(payable / step) * step
  return [...new Set([payable, up(10_000), up(50_000), up(100_000)])].slice(0, 4)
}

/** A receipt number scanned or typed: `KC-209`, `kc209` → `"KC-209"`. */
export function receiptCode(typed: string): string | null {
  const found = /^KC-?(\d{1,9})$/i.exec(typed.trim())
  return found ? `KC-${Number(found[1])}` : null
}

/** Digits only, 8 to 14 of them: most likely a barcode. */
export const looksLikeBarcode = (typed: string) => /^\d{8,14}$/.test(typed.trim())

/** A bKash ID as it is typed: capitals and digits only, at most 12. */
export const trxTyped = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12)
export const trxValid = (trx: string) => /^[A-Z0-9]{8,12}$/.test(trx)

/** Bangla digits become ASCII, everything else that is not a digit goes, at most 11. */
export const phoneTyped = (typed: string) => typed.replace(/[০-৯]/g, (d) => String("০১২৩৪৫৬৭৮৯".indexOf(d))).replace(/\D/g, "").slice(0, 11)
export const phoneValid = (phone: string) => /^01[3-9]\d{8}$/.test(phone)

/** The points a customer can use on a sale that comes to `payable` paisa: the whole balance, or as many as the sale
 * takes, never more (the server checks the same: spec/06 L4). 0: none, the balance is under the minimum. */
export function pointsUsable(loyalty: { points: number; point_taka: number; min_redeem: number }, payable: number): number {
  if (loyalty.points <= 0 || loyalty.point_taka <= 0 || loyalty.points < loyalty.min_redeem) return 0
  return Math.max(0, Math.min(loyalty.points, Math.floor(payable / (loyalty.point_taka * 100))))
}

/** Keys typed this fast one after another are a barcode scanner typing, not a person: at least `least` of them, each
 * within `gap` ms of the one before. `times` are the moments of the keys, oldest first. */
export function scanBurst(times: number[], least = 6, gap = 40): boolean {
  if (times.length < least) return false
  const last = times.slice(-least)
  return last.every((at, i) => i === 0 || at - last[i - 1]! <= gap)
}

/** The till's two columns on a small screen. The products never leave: while the sale is being paid, and after it, the
 * side opens as a sheet over them, so the cashier stays on the same page. (On a computer the side is a column anyway.) */
export function tillParts(step: "products" | "pay" | "done"): { products: "shown"; side: "shown" | "hidden"; sheet: boolean } {
  const over = step !== "products"
  return { products: "shown", side: over ? "shown" : "hidden", sheet: over }
}

/** The code a keyboard-mode scanner has just typed: the unbroken run of fast keys at the end, if it is a burst. */
export function burstCode(keys: { key: string; at: number }[], least = 6, gap = 40): string | null {
  let from = keys.length - 1
  while (from > 0 && keys[from]!.at - keys[from - 1]!.at <= gap) from--
  const run = keys.slice(Math.max(from, 0))
  return run.length >= least ? run.map((k) => k.key).join("") : null
}

/** The list cut into pieces of at most `size`, in order. */
export const inBatches = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

/** What a quantity typed by hand means, for a line that can have at most `max` pieces (`null`: no stock count), and
 * never more than 999. `null`: not a quantity (nothing, zero, a barcode), so the line stays as it was. */
export function typedQuantity(typed: string, max: number | null): { quantity: number; capped: boolean } | null {
  const text = westernDigits(typed).trim()
  if (!/^\d{1,3}$/.test(text)) return null
  const wanted = Number(text)
  const most = Math.min(max ?? 999, 999)
  if (wanted < 1 || most < 1) return null
  return wanted > most ? { quantity: most, capped: true } : { quantity: wanted, capped: false }
}

export type Layout = "tiles" | "list" | "one_screen"

/** The till screen to show for what the owner chose, on a window `width` pixels wide. The two typed lists are tables:
 * a phone has the tiles. The one-screen till needs room for the payment beside the list; with less, payment is a next
 * step, as in the list. */
export function shownLayout(chosen: string, width: number): Layout {
  if (width < 1024 || (chosen !== "list" && chosen !== "one_screen")) return "tiles"
  return chosen === "one_screen" && width >= 1200 ? "one_screen" : "list"
}
