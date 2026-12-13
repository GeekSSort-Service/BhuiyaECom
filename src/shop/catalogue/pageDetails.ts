// The owner's words about a product, as the store API sends them in `metadata` (`kc_*` keys, server/src/http/admin/page_details.rs).
// Plain data, read defensively: a value of the wrong kind is skipped, never an error on the page.

export type Highlight = { title: string | null; text: string }
export type Ingredient = { name: string; note: string | null }
export type Question = { q: string; a: string }

export type PageDetailData = {
  highlights: Highlight[]
  who: string[]
  howToUse: string[]
  ingredients: Ingredient[]
  warnings: string[]
  origin: string | null
  importer: string | null
  netQty: string | null
  batch: string | null
  faq: Question[]
}

const lines = (value: unknown): string[] =>
  typeof value === "string"
    ? value
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean)
    : []

const word = (value: unknown): string | null => (typeof value === "string" && value.trim() ? value.trim() : null)

/** "Title | sentence" or just a sentence. */
function highlight(line: string): Highlight {
  const at = line.indexOf("|")
  if (at < 0) return { title: null, text: line }
  const title = line.slice(0, at).trim()
  const text = line.slice(at + 1).trim()
  return title && text ? { title, text } : { title: null, text: title || text }
}

/** "Name: what it does" or just a name. */
function ingredient(line: string): Ingredient {
  const at = line.indexOf(":")
  if (at < 0) return { name: line, note: null }
  const name = line.slice(0, at).trim()
  const note = line.slice(at + 1).trim()
  return name ? { name, note: note || null } : { name: line, note: null }
}

export function readPageDetails(metadata: Record<string, unknown> | null | undefined): PageDetailData {
  const m = metadata ?? {}
  const faq = Array.isArray(m.kc_faq)
    ? m.kc_faq.flatMap((item): Question[] => {
        const q = item && typeof item === "object" ? word((item as Record<string, unknown>).q) : null
        const a = item && typeof item === "object" ? word((item as Record<string, unknown>).a) : null
        return q && a ? [{ q, a }] : []
      })
    : []
  return {
    highlights: lines(m.kc_highlights).map(highlight),
    who: lines(m.kc_who),
    howToUse: lines(m.kc_how_to_use),
    ingredients: lines(m.kc_ingredients).map(ingredient),
    warnings: lines(m.kc_warnings),
    origin: word(m.kc_origin),
    importer: word(m.kc_importer),
    netQty: word(m.kc_net_qty),
    batch: word(m.kc_batch),
    faq,
  }
}

export function hasPageDetails(d: PageDetailData): boolean {
  return d.highlights.length + d.who.length + d.howToUse.length + d.ingredients.length + d.warnings.length + d.faq.length > 0 || !!(d.origin || d.importer || d.netQty || d.batch)
}
