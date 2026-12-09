// When a contact-form message must be answered by (spec/08 §2.23): the reply is promised within 72 hours.

export type Due = { text: string; tone: "plain" | "warn" | "bad" | "good" }

const HOUR = 3_600_000

const dayShown = (at: string) => new Date(at).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short" })

/** "Reply due in 30h", orange under 12 hours, "5h overdue" in red, or "Resolved 29 Nov". */
export function dueText(ticket: { status: string; due_at: string; resolved_at?: string | null }, now: Date = new Date()): Due {
  if (ticket.status === "resolved") return { text: ticket.resolved_at ? `Resolved ${dayShown(ticket.resolved_at)}` : "Resolved", tone: "good" }
  const left = new Date(ticket.due_at).getTime() - now.getTime()
  if (left < 0) return { text: `${Math.max(1, Math.floor(-left / HOUR))}h overdue`, tone: "bad" }
  const hours = Math.floor(left / HOUR)
  return { text: hours < 1 ? "Reply due within the hour" : `Reply due in ${hours}h`, tone: hours < 12 ? "warn" : "plain" }
}

export const TOPICS: Record<string, string> = { order: "Order", delivery: "Delivery", product: "Product", refund: "Return / refund", other: "Other" }

/** How many SMS messages a text needs: 160 letters each in plain English, 70 once it has Bangla. */
export function smsParts(text: string): number {
  if (!text) return 0
  const plain = /^[\x20-\x7E\n\r]*$/.test(text)
  const one = plain ? 160 : 70
  const many = plain ? 153 : 67
  return text.length <= one ? 1 : Math.ceil(text.length / many)
}

/** A message cut where it names an order (`#12`, `order 12`, `order no. 12`), so each order number can be a link. */
export function orderParts(text: string): (string | { said: string; number: string })[] {
  const parts: (string | { said: string; number: string })[] = []
  let from = 0
  for (const found of text.matchAll(/(?:#|\border\s*(?:no\.?|number)?\s*#?)(\d{1,9})\b/gi)) {
    const at = found.index ?? 0
    if (at > from) parts.push(text.slice(from, at))
    parts.push({ said: found[0], number: found[1] ?? "" })
    from = at + found[0].length
  }
  if (from < text.length) parts.push(text.slice(from))
  return parts
}

/** Where a link to an order by its number goes: the order desk opens it. */
export const orderLink = (number: string) => `#/orders?open=${encodeURIComponent(number.replace(/\D/g, ""))}`
