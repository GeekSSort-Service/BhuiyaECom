// Amounts are typed and shown in taka, and travel as whole paisa. No arithmetic on fractions: 19.99 * 100 is not 1999
// in JavaScript, so the digits before and after the point are read apart.

import { digits } from "../lang"

const BANGLA = "০১২৩৪৫৬৭৮৯"

/** `"19.99"` → 1999. `null` for anything that is not an amount with at most two decimals. */
export function takaToPaisa(typed: string): number | null {
  const text = typed
    .replace(/[০-৯]/g, (digit) => String(BANGLA.indexOf(digit)))
    .replace(/,/g, "")
    .trim()
  // nine digits of taka is far more than any price, and well inside what numbers hold exactly
  const parts = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text)
  if (!parts) return null
  const [, taka, fraction = ""] = parts
  return Number(taka) * 100 + Number(fraction.padEnd(2, "0"))
}

/** 54405 → `"544.05"`, 45000 → `"450"`. */
export function paisaToTaka(paisa: number): string {
  const sign = paisa < 0 ? "-" : ""
  const size = Math.abs(paisa)
  const taka = Math.trunc(size / 100)
  const rest = size % 100
  return rest === 0 ? `${sign}${taka}` : `${sign}${taka}.${String(rest).padStart(2, "0")}`
}

/** On paper the customer keeps (invoices, receipts, labels): always Western digits. 10264000 → `"৳1,02,640"`. */
export function takaPrinted(paisa: number): string {
  const [taka = "0", fraction] = paisaToTaka(Math.abs(paisa)).split(".")
  // the last three digits, then twos: ৳1,02,640
  const marked = taka.replace(/\B(?=(\d{2})*\d{3}$)/g, ",")
  return `${paisa < 0 ? "-" : ""}৳${marked}${fraction ? `.${fraction}` : ""}`
}

/** For reading on the screens, not for typing back: 123456789 → `"৳12,34,567.89"`, in Bangla `"৳১২,৩৪,৫৬৭.৮৯"`. */
export const takaShown = (paisa: number): string => digits(takaPrinted(paisa))
