// The Ads page's small rules: the days a choice covers, and how a ratio is written.

/** `2026-11-30` moved by `days` (negative goes back). Calendar days; no clock involved. */
export function addDays(day: string, days: number): string {
  const at = new Date(`${day}T00:00:00Z`)
  at.setUTCDate(at.getUTCDate() + days)
  return at.toISOString().slice(0, 10)
}

/** The last `days` days ending `today`, both included. */
export const lastDays = (days: number, today: string) => ({ from: addDays(today, 1 - days), to: today })

/** Tenths from the server: 27 → `"2.7×"`, 110 → `"11×"`; none → `"—"`. */
export function timesText(tenths: number | null | undefined): string {
  if (tenths === null || tenths === undefined) return "—"
  const whole = Math.trunc(tenths / 10)
  const rest = tenths % 10
  return rest === 0 ? `${whole}×` : `${whole}.${rest}×`
}

/** Green from 3 times what was spent, red below 1. */
export const timesTone = (tenths: number | null | undefined) => (tenths === null || tenths === undefined ? "plain" : tenths >= 30 ? "good" : tenths < 10 ? "bad" : "plain")

/** What one click cost, in paisa, rounded to the nearest paisa; `null` without spend in taka or without clicks. */
export function perClick(spendPaisa: number | null | undefined, clicks: number): number | null {
  if (spendPaisa === null || spendPaisa === undefined || clicks <= 0 || spendPaisa < 0) return null
  // whole numbers only: (2 × spend + clicks) ÷ (2 × clicks), cut, is spend ÷ clicks rounded half up
  return Math.floor((2 * spendPaisa + clicks) / (2 * clicks))
}

/** Hundredths of another currency: 1550, "USD" → `"USD 15.50"`. */
export function foreignShown(hundredths: number, currency: string): string {
  const whole = Math.trunc(hundredths / 100)
  const rest = String(hundredths % 100).padStart(2, "0")
  return `${currency} ${whole.toLocaleString("en-US")}.${rest}`
}

/** What to add to an advert's link so its orders are counted under it. */
export const LINK_TAGS = {
  facebook: "utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}",
  google: "utm_source=google&utm_medium=cpc&utm_campaign=<campaign name>",
}
