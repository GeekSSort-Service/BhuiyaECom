/** The shop page's form as typed (the part of it that is counted). */
export type PageForm = {
  highlights: string
  who: string
  how_to_use: string
  ingredients: string
  warnings: string
  origin: string
  importer: string
  net_qty: string
  batch: string
  refill: string
  faq: { q: string; a: string }[]
  videos: { url: string; title: string }[]
}

const written = (text: string) => text.trim() !== ""

/** How many boxes of each part are written: the text boxes, the facts (and "lasts about"), the questions with an answer, the videos with an address. */
export function sectionsFilled(form: PageForm): { text: number; facts: number; faq: number; videos: number } {
  return {
    text: [form.highlights, form.who, form.how_to_use, form.ingredients, form.warnings].filter(written).length,
    facts: [form.origin, form.importer, form.net_qty, form.batch, form.refill].filter(written).length,
    faq: form.faq.filter((f) => written(f.q) && written(f.a)).length,
    videos: form.videos.filter((v) => written(v.url)).length,
  }
}
