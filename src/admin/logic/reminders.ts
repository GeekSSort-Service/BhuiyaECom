// Small rules of the Reminders and E-mails screens (spec/08 §2.9, §2.12).

export type Tone = "plain" | "good" | "warn" | "bad"

/** "12 days left", orange at 5 or fewer, "Runs out today", "Ran out 3 days ago" in red. */
export function runsOut(daysLeft: number): { text: string; tone: Tone } {
  if (daysLeft === 0) return { text: "Runs out today", tone: "bad" }
  if (daysLeft < 0) return { text: `Ran out ${-daysLeft} ${daysLeft === -1 ? "day" : "days"} ago`, tone: "bad" }
  return { text: `${daysLeft} ${daysLeft === 1 ? "day" : "days"} left`, tone: daysLeft <= 5 ? "warn" : "plain" }
}

/** The Dhaka day `plus` days from now, `YYYY-MM-DD`. */
export function dhakaDay(plus = 0, now: Date = new Date()): string {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)
  const day = new Date(`${today}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + plus)
  return day.toISOString().slice(0, 10)
}

/** A WhatsApp chat with the message typed in: `01712345678` → `wa.me/8801712345678`. */
export const whatsapp = (phone: string, text: string) => `https://wa.me/88${phone}?text=${encodeURIComponent(text)}`

export const STATUS: Record<string, { text: string; tone: Tone }> = {
  due: { text: "Call today", tone: "bad" },
  planned: { text: "Follow-up", tone: "plain" },
  quiet: { text: "Quiet", tone: "warn" },
  active: { text: "Active", tone: "good" },
  stopped: { text: "Stopped", tone: "plain" },
}

export const HOW: Record<string, string> = { sms: "SMS", whatsapp: "WhatsApp", call: "Called", note: "Note", stop: "Reminders stopped", resume: "Reminders resumed", followup: "Follow-up" }

/** What a message's state means, for the send log. */
export const SENT: Record<string, { text: string; tone: Tone }> = {
  waiting: { text: "Waiting", tone: "warn" },
  sent: { text: "Sent", tone: "good" },
  not_connected: { text: "Not sent: not connected", tone: "plain" },
  failed: { text: "Failed", tone: "bad" },
}

/** Puts `{name}` where the cursor is in a box's text. */
export function insertAt(text: string, start: number, end: number, name: string): { text: string; cursor: number } {
  const token = `{${name}}`
  return { text: text.slice(0, start) + token + text.slice(end), cursor: start + token.length }
}

/** One cell of a CSV file: quoted when it holds a comma, quote or line break; a cell that a spreadsheet would run as a
 *  formula (`=`, `+`, `-`, `@`) starts with `'` so it is shown as text. */
export function csvCell(value: string | number): string {
  let text = String(value)
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** A CSV file Excel opens with Bangla intact (it starts with a byte-order mark), one line per row. */
export const csvFile = (rows: (string | number)[][]) => `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`

/** `01712345678` → `01712-345678`: a spreadsheet keeps the first 0 of a number written this way. */
export const phoneForSheet = (phone: string) => (/^01\d{9}$/.test(phone) ? `${phone.slice(0, 5)}-${phone.slice(5)}` : phone)
