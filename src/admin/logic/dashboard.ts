// The dashboard's own sums. Dates are the server's Dhaka dates ("2026-11-29") and are only ever read as UTC, so the
// computer's own time zone cannot move them. Amounts are whole paisa and are only added.

import type { Schemas } from "../api"

export type Day = Schemas["DashboardDay"]
export type Measure = "orders" | "sales_paisa" | "pieces" | "website_paisa" | "counter_paisa"

export const utc = (date: string) => new Date(`${date}T00:00:00Z`)

/** The last `days` days in buckets of `size`, and the `days` before them, both oldest first. */
export function buckets(daily: Day[], days: number, size: number, measure: Measure) {
  const count = Math.ceil(days / size)
  const current: number[] = []
  const previous: number[] = []
  const dates: { from: string; to: string }[] = []
  const sum = (from: number, to: number) =>
    daily.slice(Math.max(0, from), Math.max(0, to)).reduce((total, day) => total + day[measure], 0)
  for (let b = 0; b < count; b++) {
    const end = daily.length - (count - 1 - b) * size
    current.push(sum(end - size, end))
    previous.push(sum(end - size - days, end - days))
    dates.push({ from: daily[Math.max(0, end - size)]?.date ?? "", to: daily[end - 1]?.date ?? "" })
  }
  return { current, previous, dates }
}

/** How a figure moved. `null` when there was nothing either time. */
export function change(current: number, previous: number): { up: boolean; text: string } | null {
  if (previous === 0) return current === 0 ? null : { up: true, text: "new" }
  const percent = ((current - previous) / previous) * 100
  return { up: percent >= 0, text: `${Math.abs(percent).toFixed(1)}%` }
}

/** The last `weeks` weeks, a column each, Sunday first. Days still to come are `null`. */
export function calendar(daily: Day[], weeks: number): (Day | null)[][] {
  const last = daily.at(-1)
  if (!last) return []
  const today = utc(last.date).getUTCDay()
  return Array.from({ length: weeks }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => {
      const ago = (weeks - 1 - week) * 7 + (today - weekday)
      return ago < 0 ? null : (daily[daily.length - 1 - ago] ?? null)
    }),
  )
}

const WEEKDAYS = ["Sundays", "Mondays", "Tuesdays", "Wednesdays", "Thursdays", "Fridays", "Saturdays"]

/** Days in a row with an order up to today, the best day, and the weekday that brings most orders. */
export function habits(daily: Day[]) {
  let streak = 0
  while (streak < daily.length && (daily[daily.length - 1 - streak]?.orders ?? 0) > 0) streak++
  const total = daily.reduce((sum, day) => sum + day.orders, 0)
  let best: { date: string; orders: number } | null = null
  const byWeekday = WEEKDAYS.map(() => 0)
  for (const day of daily) {
    if (day.orders > (best?.orders ?? 0)) best = { date: day.date, orders: day.orders }
    const weekday = utc(day.date).getUTCDay()
    byWeekday[weekday] = (byWeekday[weekday] ?? 0) + day.orders
  }
  const weekday = total ? (WEEKDAYS[byWeekday.indexOf(Math.max(...byWeekday))] ?? null) : null
  return { streak, best, weekday, total }
}

export type Outcomes = Schemas["DashboardOutcomes"]
export type Rate = { percent: number | null; part: number; whole: number; alert: boolean }

/** The old shop's limits: fewer than 80 in 100 parcels delivered, or more than 20 in 100 orders lost, is a warning. */
export const DELIVERED_AT_LEAST = 80
export const LOST_AT_MOST = 20

const rate = (part: number, whole: number, alert: (percent: number) => boolean): Rate => {
  const percent = whole > 0 ? Math.round((part / whole) * 100) : null
  return { percent, part, whole, alert: percent !== null && alert(percent) }
}

/**
 * How the website's orders turned out, from where the orders placed in the range stand now:
 *  - confirmed: of the orders answered on the call (no longer waiting), the share not cancelled
 *  - delivered: of the parcels whose trip is over, the share delivered rather than brought back
 *  - cancelled: of all orders placed, the share cancelled or brought back
 * A rate is `null` when there is nothing to divide by yet.
 */
export function rates(o: Outcomes) {
  const placed = o.pending + o.confirmed + o.booked + o.in_transit + o.delivered + o.returned + o.cancelled
  const answered = placed - o.pending
  return {
    confirmed: rate(answered - o.cancelled, answered, () => false),
    delivered: rate(o.delivered, o.delivered + o.returned, (p) => p < DELIVERED_AT_LEAST),
    cancelled: rate(o.cancelled + o.returned, placed, (p) => p > LOST_AT_MOST),
  }
}
