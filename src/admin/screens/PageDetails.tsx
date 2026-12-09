// "Product page details" on a product (spec/08 §3.3, §4.4): what the shop's product page says besides the name,
// price and description. Saved together with one button.

import { Plus, Trash2 } from "lucide-react"
import { useState, type FormEvent, type ReactNode } from "react"
import { get, post, type Schemas } from "../api"
import { Badge, toast } from "../components/ui/kit"
import { Switch } from "../components/ui/showing"
import { takaShown } from "../logic/money"
import { sectionsFilled } from "../logic/pageFill"
import { Problem, useAction, useLoad } from "../ui"
import { digits, words } from "../lang"

const t = words("products")

type Details = Schemas["PageDetails"]
type Text = "highlights" | "who" | "how_to_use" | "ingredients" | "warnings" | "origin" | "importer" | "net_qty" | "batch"
type Typed = Record<Text, string> & { refill: string; faq: { q: string; a: string }[]; videos: { url: string; title: string }[] }

const LONG: [Text, string, string][] = [
  ["highlights", "Key benefits (one per line)", "Gentle | Mild enough for every day"],
  ["who", "Who it is for", "Adults with dry skin"],
  ["how_to_use", "How to use", "Apply twice a day on clean skin"],
  ["ingredients", "What is inside (one per line)", "Aloe vera: soothes the skin"],
  ["warnings", "Warnings", "For outside use only"],
]
const SHORT: [Text, string, number, string][] = [
  ["origin", "Made in", 120, "Bangladesh"],
  ["importer", "Importer", 200, ""],
  ["net_qty", "How much is in the pack", 120, "100 g"],
  ["batch", "Batch number", 120, ""],
]
function typedFrom(d: Details): Typed {
  const text = (key: Text) => d[key] ?? ""
  return {
    highlights: text("highlights"),
    who: text("who"),
    how_to_use: text("how_to_use"),
    ingredients: text("ingredients"),
    warnings: text("warnings"),
    origin: text("origin"),
    importer: text("importer"),
    net_qty: text("net_qty"),
    batch: text("batch"),
    refill: d.refill_days == null ? "" : String(d.refill_days),
    faq: (d.faq ?? []).map((f) => ({ q: f.q ?? "", a: f.a ?? "" })),
    videos: (d.videos ?? []).map((v) => ({ url: v.url ?? "", title: v.title ?? "" })),
  }
}

export function PageDetails({ product }: { product: string }) {
  const { data, error, again } = useLoad(() => get<Schemas["ProductPageDetails"]>(`/admin/products/${product}/page`), [product])
  if (error) return <Problem text={error} />
  if (!data) return null
  return <DetailsForm key={JSON.stringify(data)} product={product} read={data} onSaved={again} />
}

function DetailsForm({ product, read, onSaved }: { product: string; read: Schemas["ProductPageDetails"]; onSaved: () => void }) {
  const [form, setForm] = useState(() => typedFrom(read.details))
  const [restricted, setRestricted] = useState(read.restricted)
  const action = useAction()
  const set = (key: Text) => (e: { target: { value: string } }) => setForm((now) => ({ ...now, [key]: e.target.value }))
  const save = (event: FormEvent) => {
    event.preventDefault()
    const refill = form.refill.trim()
    if (refill && !/^\d{1,3}$/.test(refill)) {
      action.setError(t('"Lasts about" is a number of days, or empty'))
      return
    }
    action.run(async () => {
      const { refill: _, faq, videos, ...texts } = form
      await post(`/admin/products/${product}/page`, {
        details: { ...texts, refill_days: refill ? Number(refill) : null, faq, videos },
        restricted,
      } satisfies Schemas["ProductPageDetailsChange"])
      toast(t("Product page details saved"))
      onSaved()
    })
  }

  const filled = sectionsFilled(form)
  return (
    <form onSubmit={save} className="page-form">
      <p className="mt-3! mb-2!">
        <Badge tone={read.filled === 9 ? "good" : "warn"}>{t("{n} of 9 filled in", { n: read.filled })}</Badge>{" "}
        <span className="soft">{t("Open a part to write it. An empty box is left out of the shop's page.")}</span>
      </p>

      <Fold title={t("What the page says")} done={filled.text} of={5} open>
        {LONG.map(([key, label, example]) => (
          <label key={key} className="field">
            <span>{t(label)}</span>
            <textarea rows={2} maxLength={4000} value={form[key]} placeholder={t(example)} onChange={set(key)} />
          </label>
        ))}
      </Fold>

      <Fold title={t("Facts and numbers")} done={filled.facts} of={5}>
        <div className="grid gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
          {SHORT.map(([key, label, longest, example]) => (
            <label key={key} className="field">
              <span>{t(label)}</span>
              <input maxLength={longest} value={form[key]} placeholder={example && t(example)} onChange={set(key)} />
            </label>
          ))}
          <label className="field">
            <span>{t("Lasts about (days)")}</span>
            <input inputMode="numeric" value={form.refill} placeholder="30" onChange={(e) => setForm({ ...form, refill: e.target.value })} />
            <small className="soft">{t("For refill reminders.")}</small>
          </label>
        </div>
        <p className="soft">
          {t("MRP (the old, crossed-out price): {mrp}; set it under Sizes and prices. Expiry: {expiry}; set it on Inventory.", { mrp: read.mrp_paisa != null ? takaShown(read.mrp_paisa) : t("none"), expiry: read.expiry ? digits(read.expiry) : t("none") })}
        </p>
      </Fold>

      <Fold title={t("Questions and answers")} done={filled.faq} of={form.faq.length}>
        <p className="soft">{t("The standard questions (delivery, returns, payment) are answered by the website. Add the ones about this product.")}</p>
        {form.faq.map((f, n) => (
          <div key={n} className="mb-3 rounded-[12px] border border-(--bd) p-3">
            <label className="field">
              <span>{t("Question {n}", { n: n + 1 })}</span>
              <input maxLength={300} value={f.q} onChange={(e) => setForm({ ...form, faq: form.faq.map((x, i) => (i === n ? { ...x, q: e.target.value } : x)) })} />
            </label>
            <label className="field">
              <span>{t("Answer")}</span>
              <textarea rows={2} maxLength={2000} value={f.a} onChange={(e) => setForm({ ...form, faq: form.faq.map((x, i) => (i === n ? { ...x, a: e.target.value } : x)) })} />
            </label>
            <button type="button" className="quiet" onClick={() => setForm({ ...form, faq: form.faq.filter((_, i) => i !== n) })}>
              <Trash2 size={15} aria-hidden /> {t("Remove")}
            </button>
          </div>
        ))}
        {form.faq.length < 10 && (
          <button type="button" className="quiet" onClick={() => setForm({ ...form, faq: [...form.faq, { q: "", a: "" }] })}>
            <Plus size={15} aria-hidden /> {t("Add a question")}
          </button>
        )}
      </Fold>

      <Fold title={t("Video links")} done={filled.videos} of={form.videos.length}>
        <p className="soft">{t("A YouTube or Facebook address starting with https://. To upload a video file, use Videos on the Details tab.")}</p>
        {form.videos.map((v, n) => (
          <div key={n} className="grid gap-x-4 sm:grid-cols-[2fr_1fr_auto] sm:items-end">
            <label className="field">
              <span>{t("Address")}</span>
              <input type="url" maxLength={500} value={v.url} onChange={(e) => setForm({ ...form, videos: form.videos.map((x, i) => (i === n ? { ...x, url: e.target.value } : x)) })} />
            </label>
            <label className="field">
              <span>{t("Title")}</span>
              <input maxLength={120} value={v.title} onChange={(e) => setForm({ ...form, videos: form.videos.map((x, i) => (i === n ? { ...x, title: e.target.value } : x)) })} />
            </label>
            <button type="button" className="quiet mb-3" aria-label={t("Remove video")} onClick={() => setForm({ ...form, videos: form.videos.filter((_, i) => i !== n) })}>
              <Trash2 size={15} aria-hidden />
            </button>
          </div>
        ))}
        {form.videos.length < 6 && (
          <button type="button" className="quiet" onClick={() => setForm({ ...form, videos: [...form.videos, { url: "", title: "" }] })}>
            <Plus size={15} aria-hidden /> {t("Add a video")}
          </button>
        )}
      </Fold>

      <Fold title={t("Prescription medicine")} done={restricted ? 1 : 0} of={1}>
        <div className="flex items-center gap-3">
          <Switch on={restricted} label={t("Prescription medicine")} onChange={setRestricted} />
          <span className="soft">{t("Shown on the website, but it cannot be added to a cart there: customers are asked to call or message.")}</span>
        </div>
      </Fold>

      <div className="save-bar">
        <Problem text={action.error} />
        <div className="row mb-0!">
          <button type="submit" disabled={action.busy}>
            {action.busy ? t("Saving…") : t("Save page details")}
          </button>
        </div>
      </div>
    </form>
  )
}

/** One part of the page: a header that says how much of it is written, and the boxes when opened. */
function Fold({ title, done, of, open, children }: { title: string; done: number; of: number; open?: boolean; children: ReactNode }) {
  return (
    <details className="fold" open={open}>
      <summary>
        <span className="font-semibold">{title}</span>
        {of > 0 && <Badge tone={done > 0 ? "good" : "plain"}>{t("{n} of {m}", { n: done, m: of })}</Badge>}
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  )
}
