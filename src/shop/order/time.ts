// Order times in words, in the shop's time zone (passed in from settings, RULES 3.9; PNG: Pacific/Port_Moresby, no daylight
// saving), so the server and the browser print the same words and nothing jumps when the page wakes up.

export function formatWhen(iso: string, timeZone: string, locale = "en"): string {
  return new Intl.DateTimeFormat(locale, { timeZone, day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso))
}
