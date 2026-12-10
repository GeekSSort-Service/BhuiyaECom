// Order times in words, in the shop's time zone (passed in from settings, RULES 3.9; PNG: Pacific/Port_Moresby, no daylight
// saving), so the server and the browser print the same words and nothing jumps when the page wakes up.
//
// The pieces come from Intl, the sentence is put together here: Node and Chrome carry different locale data, and one joins the
// date and the time with "at" and a narrow no-break space where the other uses a comma and a plain space. That difference made
// the server's HTML and the browser's first render disagree (a hydration error).

export function formatWhen(iso: string, timeZone: string, locale = "en"): string {
  const parts = new Intl.DateTimeFormat(locale, { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).formatToParts(new Date(iso))
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ""
  return `${get("month")} ${get("day")}, ${get("hour")}:${get("minute")} ${get("dayPeriod").toUpperCase()}`
}

/** The shop's time zone until the settings carry it to the storefront (RULES 3.9). PNG has no daylight saving. */
export const SHOP_TIME_ZONE = "Pacific/Port_Moresby"

/** A day in words, "1 Dec 2026", by the clock in `timeZone`: the same on the server and in the browser. */
export function formatDay(iso: string, timeZone: string, locale = "en"): string {
  const parts = new Intl.DateTimeFormat(locale, { timeZone, year: "numeric", month: "short", day: "numeric" }).formatToParts(new Date(iso))
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ""
  return `${get("day")} ${get("month")} ${get("year")}`
}
