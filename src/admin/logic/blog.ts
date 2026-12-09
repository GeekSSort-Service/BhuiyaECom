// Small rules of the blog screens (spec/08 §2.17, §2.18). Dates are shown and typed in Bangladesh time.

export type PostState = "draft" | "scheduled" | "live"

/** A draft; published with a date still to come (scheduled); or on the website now (live). */
export function postState(status: string, publishedAt: string | null | undefined, now: Date = new Date()): PostState {
  if (status !== "published") return "draft"
  return publishedAt && new Date(publishedAt) > now ? "scheduled" : "live"
}

export const STATE_WORDS: Record<PostState, string> = { draft: "Draft", scheduled: "Scheduled", live: "Published" }

const parts = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
})

/** For a date-and-time box: `2026-11-30T16:00` in Dhaka. */
export function dhakaInput(at: string | Date): string {
  const found = Object.fromEntries(parts.formatToParts(new Date(at)).map((p) => [p.type, p.value]))
  return `${found.year}-${found.month}-${found.day}T${found.hour}:${found.minute}`
}

/** What a date-and-time box says, as Dhaka time, for the server. `null` when it is not a date. */
export function fromDhakaInput(typed: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(typed)) return null
  const at = new Date(`${typed}:00+06:00`)
  return Number.isNaN(at.getTime()) ? null : at.toISOString()
}

/** `30 Nov 2026` in Dhaka. */
export const dayShown = (at: string) => new Date(at).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" })

/** Topics typed with commas: no spaces around, lower case, each once. */
export function topics(typed: string): string[] {
  const seen: string[] = []
  for (const tag of typed.split(",").map((t) => t.trim().toLowerCase())) {
    if (tag && !seen.includes(tag)) seen.push(tag)
  }
  return seen
}

/** Words of the text a reader sees, for the count under the editor. */
export function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length
}

/** Minutes to read, as the server counts them: 200 words a minute, rounded, at least 1. */
export const readingMinutes = (words: number) => Math.max(1, Math.floor((words + 100) / 200))

// ── the wrong-language warning ──────────────────────────────────────────

/** Of the letters in `text`, how many in a hundred are Bangla (whole number). */
export function banglaShare(text: string): number {
  let bangla = 0
  let latin = 0
  for (const c of text) {
    if (/[ঀ-৿]/.test(c)) bangla += 1
    else if (/[A-Za-z]/.test(c)) latin += 1
  }
  const all = bangla + latin
  return all === 0 ? 0 : Math.round((bangla * 100) / all)
}

/** The language the text looks written in, when it is not the one chosen; `null` when they agree or it is too short to
 *  tell (under 20 words). More than 30 in a hundred letters Bangla is Bangla; under 5 is English. */
export function otherLanguage(text: string, lang: "en" | "bn"): "en" | "bn" | null {
  if (wordCount(text) < 20) return null
  const share = banglaShare(text)
  if (lang === "en" && share > 30) return "bn"
  if (lang === "bn" && share < 5) return "en"
  return null
}

// ── "Before you publish" ───────────────────────────────────────────────

/** What the checks need of the article, measured on the page (`articleFacts`). */
export type ArticleFacts = {
  words: number
  /** Headings readers can jump to (H2 and H3). */
  headings: number
  /** Words in the longest paragraph. */
  longestParagraph: number
  pictures: number
  /** Pictures without a description. */
  undescribed: number
}

export type Check = { key: string; label: string; ok: boolean; hint: string }

/** The nine checks before publishing. They are advice: publishing is never stopped by them. */
export function blogChecks(post: { title: string; excerpt: string; cover: string; tags: number; lang: "en" | "bn"; text: string }, facts: ArticleFacts): Check[] {
  const excerpt = post.excerpt.trim().length
  const long = facts.words >= 300
  return [
    { key: "title", label: "A title", ok: post.title.trim().length >= 10, hint: "10 letters or more, saying what the reader gets" },
    { key: "cover", label: "A cover picture", ok: post.cover !== "", hint: "shown on the blog list and when shared" },
    { key: "excerpt", label: "A short description", ok: excerpt >= 80 && excerpt <= 200, hint: "80 to 200 letters" },
    { key: "length", label: "Long enough", ok: long, hint: "300 words or more" },
    { key: "headings", label: "Split into parts", ok: facts.headings >= (long ? 2 : 1), hint: "headings every few paragraphs" },
    { key: "paragraphs", label: "Short paragraphs", ok: facts.words > 0 && facts.longestParagraph <= 110, hint: "no paragraph over 110 words" },
    { key: "pictures", label: "Pictures described", ok: facts.undescribed === 0, hint: "a few words for each picture, for Google and blind readers" },
    { key: "topics", label: "2 to 6 topics", ok: post.tags >= 2 && post.tags <= 6, hint: "readers find similar posts by them" },
    { key: "language", label: "The language matches", ok: otherLanguage(post.text, post.lang) === null, hint: "the language chosen is the one it is written in" },
  ]
}

// ── pasting from Google Docs or Word ───────────────────────────────────

/** Bold and italic said in a `style` attribute (`font-weight:700`, `font-style:italic`), as Google Docs does. */
export function styleMarks(style: string): { bold: boolean; italic: boolean; notBold: boolean } {
  const weight = /font-weight\s*:\s*([a-z0-9]+)/i.exec(style)?.[1]?.toLowerCase()
  const bold = weight === "bold" || weight === "bolder" || (!!weight && /^\d+$/.test(weight) && Number(weight) >= 600)
  const notBold = weight === "normal" || weight === "lighter" || (!!weight && /^\d+$/.test(weight) && Number(weight) < 600)
  return { bold, italic: /font-style\s*:\s*italic/i.test(style), notBold }
}

/** The heading levels pasted (1 to 6), ranked onto the two the blog uses: the biggest becomes a heading (2), every
 *  smaller one a sub-heading (3). */
export function rankHeadings(levels: number[]): Map<number, 2 | 3> {
  const found = [...new Set(levels)].sort((a, b) => a - b)
  return new Map(found.map((level, place) => [level, place === 0 ? 2 : 3]))
}

/** A short line that is bold all through and does not end like a sentence reads as a heading. */
export const looksLikeHeading = (text: string, allBold: boolean) => {
  const line = text.trim()
  return allBold && line.length >= 3 && line.length <= 80 && !/[.,;:!?।]$/.test(line)
}

/** The real address behind Google's `https://www.google.com/url?q=<address>&…`; others as they are. Only web, mail and
 *  shop addresses are kept: `null` for anything else. */
export function realLink(href: string): string | null {
  let address = href.trim()
  const google = /^https?:\/\/(www\.)?google\.[a-z.]+\/url\?/i.test(address)
  if (google) {
    const q = new URLSearchParams(address.slice(address.indexOf("?") + 1)).get("q")
    if (q) address = q
  }
  if (/^(https?:|mailto:)/i.test(address)) return address
  if (address.startsWith("/") && !address.startsWith("//")) return address
  return null
}

const KEPT = new Set(["P", "BR", "H2", "H3", "H4", "STRONG", "EM", "U", "S", "A", "UL", "OL", "LI", "BLOCKQUOTE", "HR", "TABLE", "THEAD", "TBODY", "TR", "TH", "TD"])
const DROPPED = new Set(["SCRIPT", "STYLE", "META", "LINK", "TITLE", "HEAD", "XML", "svg", "SVG", "IFRAME", "OBJECT", "NOSCRIPT", "TEMPLATE", "BUTTON", "INPUT", "SELECT", "TEXTAREA"])

const BULLET = /^\s*[·•▪◦§o]\s+/
const NUMBER = /^\s*(\d{1,3}|[০-৯]{1,3})[.)]\s+/

/** A pasted line that starts like a list item: `"· Milk"` is a bullet, `"1. Milk"` or `"১. দুধ"` a numbered one. */
export function listKind(text: string): "ul" | "ol" | null {
  if (BULLET.test(text)) return "ul"
  if (NUMBER.test(text)) return "ol"
  return null
}

/** The `·` or `1.` at the start of a list item's text, taken off. */
function dropMarker(item: Element) {
  const walker = item.ownerDocument.createTreeWalker(item, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const text = walker.currentNode as Text
    if (!text.data.trim()) continue
    text.data = text.data.replace(BULLET, "").replace(NUMBER, "")
    return
  }
}

/** What was pasted from Google Docs, Word or a web page, cleaned in the browser: headings, lists, links, bold, italic and
 *  tables are kept; styles, colours, fonts and classes go; pictures are left out (they would load from someone else's
 *  site), and counted. The server cleans it again before it is kept. Uses the browser's own HTML reader. */
export function tidyPasted(html: string): { html: string; pictures: number; headings: number } {
  const doc = new DOMParser().parseFromString(html, "text/html")
  const body = doc.body
  let pictures = 0
  let headings = 0
  // Word's hidden notes (<!--[if …]-->) and the like
  const notes = doc.createTreeWalker(body, NodeFilter.SHOW_COMMENT)
  const comments: Node[] = []
  while (notes.nextNode()) comments.push(notes.currentNode)
  for (const note of comments) note.parentNode?.removeChild(note)
  const levels = [...body.querySelectorAll("h1,h2,h3,h4,h5,h6")].map((h) => Number(h.tagName.slice(1)))
  const rank = rankHeadings(levels)

  const wrap = (node: Element, tag: string) => {
    const outer = doc.createElement(tag)
    while (node.firstChild) outer.append(node.firstChild)
    node.append(outer)
  }
  const unwrap = (node: Element) => node.replaceWith(...node.childNodes)
  const rename = (node: Element, tag: string) => {
    const next = doc.createElement(tag)
    while (node.firstChild) next.append(node.firstChild)
    for (const name of ["colspan", "rowspan"]) {
      const value = node.getAttribute(name)
      if (value && /^\d{1,2}$/.test(value)) next.setAttribute(name, value)
    }
    node.replaceWith(next)
    return next
  }

  // deepest first, so a parent sees its children already cleaned
  const all = [...body.querySelectorAll("*")].reverse()
  for (const node of all) {
    const tag = node.tagName.toUpperCase()
    if (DROPPED.has(tag) || DROPPED.has(node.tagName)) {
      node.remove()
      continue
    }
    if (tag === "IMG" || tag === "PICTURE" || tag === "VIDEO") {
      pictures += tag === "IMG" ? 1 : 0
      node.remove()
      continue
    }
    const style = node.getAttribute("style") ?? ""
    const marks = styleMarks(style)
    // Google Docs puts the whole paste in <b style="font-weight:normal">: that is not bold
    if ((tag === "B" || tag === "STRONG") && marks.notBold) {
      unwrap(node)
      continue
    }
    if (marks.italic && tag !== "EM" && tag !== "I") wrap(node, "em")
    if (marks.bold && tag !== "STRONG" && tag !== "B" && !node.closest("h1,h2,h3,h4,h5,h6")) wrap(node, "strong")

    let kept: Element = node
    if (/^H[1-6]$/.test(tag)) {
      kept = rename(node, `h${rank.get(Number(tag.slice(1))) ?? 3}`)
    } else if (tag === "B") kept = rename(node, "strong")
    else if (tag === "I") kept = rename(node, "em")
    else if (tag === "STRIKE" || tag === "DEL") kept = rename(node, "s")
    else if (tag === "DIV" || tag === "SECTION" || tag === "ARTICLE") {
      // a block that holds blocks goes; one that holds text is a paragraph
      if (node.querySelector("p,h2,h3,h4,ul,ol,table,blockquote,div")) {
        unwrap(node)
        continue
      }
      kept = rename(node, "p")
    } else if (!KEPT.has(tag)) {
      unwrap(node)
      continue
    }
    for (const name of [...kept.getAttributeNames()]) {
      if (kept.tagName === "A" && name === "href") continue
      if ((kept.tagName === "TD" || kept.tagName === "TH") && (name === "colspan" || name === "rowspan")) continue
      kept.removeAttribute(name)
    }
    if (kept.tagName === "A") {
      const address = realLink(kept.getAttribute("href") ?? "")
      if (address) kept.setAttribute("href", address)
      else unwrap(kept)
    }
  }

  // a table without a heading row gets its first row as one
  for (const table of body.querySelectorAll("table")) {
    if (table.querySelector("th")) continue
    const first = table.querySelector("tr")
    for (const cell of first ? [...first.querySelectorAll("td")] : []) rename(cell, "th")
  }

  // without real headings, short all-bold lines become headings
  if (levels.length === 0) {
    for (const p of [...body.querySelectorAll("p")]) {
      const inner = p.firstElementChild
      const only = p.children.length === 1 && inner?.tagName === "STRONG" && p.textContent?.trim() === inner.textContent?.trim()
      if (looksLikeHeading(p.textContent ?? "", only)) {
        const h = doc.createElement("h2")
        h.textContent = (p.textContent ?? "").trim()
        p.replaceWith(h)
        headings += 1
      }
    }
  }
  // Word writes a list as paragraphs that start with "·" or "1.": they become a real list
  for (const p of [...body.querySelectorAll("p")]) {
    const text = p.textContent ?? ""
    const kind = listKind(text)
    if (!kind || !p.isConnected) continue
    const list = doc.createElement(kind)
    p.before(list)
    let next: Element | null = p
    while (next && next.tagName === "P" && listKind(next.textContent ?? "") === kind) {
      const item = doc.createElement("li")
      while (next.firstChild) item.append(next.firstChild)
      dropMarker(item)
      const after: Element | null = next.nextElementSibling
      next.remove()
      list.append(item)
      next = after
    }
  }
  // empty paragraphs left by the clean-up
  for (const p of [...body.querySelectorAll("p,li,h2,h3,h4")]) {
    if (!p.textContent?.trim() && !p.querySelector("br,hr")) p.remove()
  }
  return { html: body.innerHTML.trim(), pictures, headings }
}

/** What the checks need, measured on the article on the page. */
export function articleFacts(article: HTMLElement): ArticleFacts {
  const paragraphs = [...article.querySelectorAll("p,li")].map((p) => wordCount(p.textContent ?? ""))
  const pictures = [...article.querySelectorAll("img")]
  return {
    words: wordCount(article.innerText ?? article.textContent ?? ""),
    headings: article.querySelectorAll("h2,h3").length,
    longestParagraph: Math.max(0, ...paragraphs),
    pictures: pictures.length,
    undescribed: pictures.filter((img) => !(img.getAttribute("alt") ?? "").trim()).length,
  }
}
