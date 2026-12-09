// A business day is an Asia/Dhaka day, whatever the clock of the computer or phone says (CLAUDE.md).

const dhaka = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" })

/** `2026-11-29` */
export const dhakaDay = (at: Date = new Date()) => dhaka.format(at)

// Dhaka keeps one offset all year (no summer time), so a moment there is UTC + 6 hours.
const SIX_HOURS = 6 * 60 * 60 * 1000

/** A moment from the server as a `datetime-local` box shows it in Dhaka: `2026-12-01T10:00`. */
export const dhakaMinute = (iso: string) => new Date(new Date(iso).getTime() + SIX_HOURS).toISOString().slice(0, 16)

/** What was typed in a `datetime-local` box, read as Dhaka time, for the server. Empty is none. */
export const fromDhakaMinute = (typed: string) => (typed ? new Date(`${typed}:00+06:00`).toISOString() : null)

/** `1 Dec 2026, 10:00` in Dhaka. */
export const dhakaShown = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })
