// Settings → Website words (spec/08 §2.22 "Banner picture and % sticker" and "Words on every product page"): the shop
// window's two switches, and the owner's words shown on every product page. Every text has an English box and a
// Bangla box; an empty box keeps the website's own wording.

import { Plus, Trash2, Type } from "lucide-react"
import { useState, type FormEvent, type ReactNode } from "react"
import { get, post, type Schemas } from "../api"
import { PageHead, toast } from "../components/ui/kit"
import { PicturePicker, Switch, type Picture } from "../components/ui/showing"
import { known, words } from "../lang"
import { packsFrom } from "../logic/packs"
import { Problem, useAction, useLoad } from "../ui"

const t = words("website")

type Pair = { en: string; bn: string }
type Row = { q: Pair; us: Pair; them: Pair }
type Words = {
  strip: { on: boolean; lines: Pair[] }
  compare: { on: boolean; title: Pair; rows: Row[] }
  help: { on: boolean; title: Pair; text: Pair }
  packs: { on: boolean; options: string }
}

const LONGEST = 200
const MOST_ROWS = 6
const empty = (): Pair => ({ en: "", bn: "" })
const pair = (p?: Schemas["WordsPair"]): Pair => ({ en: p?.en ?? "", bn: p?.bn ?? "" })

function typedFrom(page: Schemas["ProductPage"]): Words {
  const lines = (page.strip.lines ?? []).map(pair)
  while (lines.length < 3) lines.push(empty())
  return {
    strip: { on: page.strip.on ?? true, lines: lines.slice(0, 3) },
    compare: { on: page.compare.on ?? true, title: pair(page.compare.title), rows: (page.compare.rows ?? []).map((r) => ({ q: pair(r.q), us: pair(r.us), them: pair(r.them) })) },
    help: { on: page.help.on ?? true, title: pair(page.help.title), text: pair(page.help.text) },
    packs: { on: page.packs.on ?? true, options: (page.packs.options ?? []).join(", ") },
  }
}

export function WebsiteWords() {
  return (
    <>
      <PageHead title={t("Website words")} icon={Type} sub={t("The shop window and the words on every product page. The website shows a change within a minute.")} />
      <ShopWindow />
      <ProductPageWords />
    </>
  )
}

function ShopWindow() {
  const { data, error, again } = useLoad(() => get<Schemas["DisplayRead"]>("/admin/display"), [])
  const action = useAction()
  const save = (change: Schemas["DisplayChange"], said: string) =>
    action.run(async () => {
      await post("/admin/display", change)
      toast(said)
      again()
    })
  return (
    <section className="card">
      <h2 className="m-0!">{t("Shop window")}</h2>
      <p className="soft mt-0.5! mb-4!">{t("Each saves as soon as you change it.")}</p>
      <Problem text={error || action.error} />
      {data && (
        <>
          <div className="mb-4 flex items-center gap-3">
            <Switch on={data.display.discount_pill} label={t('Show the "% off" sticker over products')} disabled={action.busy} onChange={(on) => save({ discount_pill: on }, on ? t('"% off" sticker shown') : t('"% off" sticker hidden'))} />
            <span>
              <strong className="block">{t("Show the “% off” sticker over products")}</strong>
              <span className="soft">{t("On products with an old, crossed-out price.")}</span>
            </span>
          </div>
          <PicturePicker
            label={t("First slide of the home banner")}
            hint={t("About 1040 wide and 1008 tall. None: the website's own picture.")}
            picture={data.display.hero_image ?? null}
            ratio={1040 / 1008}
            onChange={(p: Picture | null) => save({ hero_image: p?.path ?? null }, p ? t("Picture saved") : t("Picture removed"))}
            onError={action.setError}
          />
        </>
      )}
    </section>
  )
}

function PairBoxes({ label, value, onChange, hint, long }: { label: string; value: Pair; onChange: (p: Pair) => void; hint?: string; long?: boolean }) {
  const box = (lang: "en" | "bn") => {
    const props = { value: value[lang], maxLength: LONGEST, lang, placeholder: t("Empty: the standard wording"), onChange: (e: { target: { value: string } }) => onChange({ ...value, [lang]: e.target.value }) }
    return (
      <label className="field">
        <span>{lang === "bn" ? t("{label} in Bangla", { label }) : label}</span>
        {long ? <textarea rows={2} {...props} /> : <input {...props} />}
      </label>
    )
  }
  return (
    <div>
      <div className="grid gap-x-4 sm:grid-cols-2">
        {box("en")}
        {box("bn")}
      </div>
      {hint && <small className="soft -mt-2 mb-2 block">{hint}</small>}
    </div>
  )
}

function Block({ title, sub, on, onSwitch, children }: { title: string; sub: string; on: boolean; onSwitch: (on: boolean) => void; children: ReactNode }) {
  return (
    <div className="border-t border-(--bd) py-4 first:border-t-0 first:pt-0">
      <div className="flex items-center gap-3">
        <Switch on={on} label={t("Show {what}", { what: title.toLowerCase() })} onChange={onSwitch} />
        <span>
          <strong className="block">{title}</strong>
          <span className="soft">{sub}</span>
        </span>
      </div>
      {on && <div className="mt-3">{children}</div>}
    </div>
  )
}

function ProductPageWords() {
  const { data, error, again } = useLoad(() => get<Schemas["ProductPageRead"]>("/admin/product-page"), [])
  return (
    <>
      <Problem text={error} />
      {data && <WordsForm key={JSON.stringify(data.product_page)} start={typedFrom(data.product_page)} onSaved={again} />}
    </>
  )
}

function WordsForm({ start, onSaved }: { start: Words; onSaved: () => void }) {
  const [w, setW] = useState(start)
  const action = useAction()
  const changed = JSON.stringify(w) !== JSON.stringify(start)
  const set = <K extends keyof Words>(key: K, value: Partial<Words[K]>) => setW((now) => ({ ...now, [key]: { ...now[key], ...value } }))
  const save = (event: FormEvent) => {
    event.preventDefault()
    const packs = packsFrom(w.packs.options)
    if (typeof packs === "string") {
      action.setError(known(packs))
      return
    }
    action.run(async () => {
      await post("/admin/product-page", {
        strip: w.strip,
        compare: w.compare,
        help: w.help,
        packs: { on: w.packs.on, options: packs },
      } satisfies Schemas["ProductPageChange"])
      toast(t("Product page saved"))
      onSaved()
    })
  }
  const rows = w.compare.rows
  const setRow = (n: number, row: Row) => set("compare", { rows: rows.map((r, i) => (i === n ? row : r)) })

  return (
    <form className="card" onSubmit={save}>
      <h2 className="m-0!">{t("Words on every product page")}</h2>
      <p className="soft mt-0.5! mb-4!">{t("Switch a part off to leave it out of the page. Grey words show where the website's standard wording stays.")}</p>

      <Block title={t("Promise line at the top")} sub={t("Three short promises, like delivery and returns. {dhaka} becomes the delivery time in Dhaka.")} on={w.strip.on} onSwitch={(on) => set("strip", { on })}>
        {w.strip.lines.map((line, n) => (
          <PairBoxes key={n} label={t("Promise {n}", { n: n + 1 })} value={line} onChange={(p) => set("strip", { lines: w.strip.lines.map((l, i) => (i === n ? p : l)) })} />
        ))}
      </Block>

      <Block title={t("Comparison table")} sub={t("This shop against other online sellers. {request_days} and {return_days} are filled in by the website.")} on={w.compare.on} onSwitch={(on) => set("compare", { on })}>
        <PairBoxes label={t("Heading")} value={w.compare.title} onChange={(title) => set("compare", { title })} />
        <p className="mt-0! font-medium text-(--warn)">{t("The third column is a claim about other sellers: write only what you can stand by.")}</p>
        {rows.length === 0 && <p className="soft">{t("No rows of your own: the website shows its standard rows.")}</p>}
        {rows.map((row, n) => (
          <fieldset key={n} className="mb-3 rounded-[12px] border border-(--bd) p-3">
            <legend className="px-1 font-semibold">{t("Row {n}", { n: n + 1 })}</legend>
            <PairBoxes label={t("Question")} value={row.q} onChange={(q) => setRow(n, { ...row, q })} />
            <PairBoxes label={t("This shop")} value={row.us} onChange={(us) => setRow(n, { ...row, us })} />
            <PairBoxes label={t("Other online sellers")} value={row.them} onChange={(them) => setRow(n, { ...row, them })} />
            <button type="button" className="quiet" onClick={() => set("compare", { rows: rows.filter((_, i) => i !== n) })}>
              <Trash2 size={15} aria-hidden /> {t("Remove row")}
            </button>
          </fieldset>
        ))}
        <div className="row">
          {rows.length < MOST_ROWS && (
            <button type="button" className="quiet" onClick={() => set("compare", { rows: [...rows, { q: empty(), us: empty(), them: empty() }] })}>
              <Plus size={15} aria-hidden /> {t("Add a row")}
            </button>
          )}
          {rows.length > 0 && (
            <button type="button" className="quiet" onClick={() => set("compare", { rows: [] })}>
              {t("Go back to the standard rows")}
            </button>
          )}
        </div>
        <p className="soft mb-0!">{t("A row needs the question and both answers in at least one language; a half-filled row is left out.")}</p>
      </Block>

      <Block title={t("“Need help choosing?” box")} sub={t("Who to ask. {hours} becomes the opening hours from Shop details.")} on={w.help.on} onSwitch={(on) => set("help", { on })}>
        <PairBoxes label={t("Heading")} value={w.help.title} onChange={(title) => set("help", { title })} />
        <PairBoxes label={t("Text")} value={w.help.text} onChange={(text) => set("help", { text })} long />
      </Block>

      <Block title={t("Choose a pack")} sub={t("Buttons to buy 1, 2 or 3 pieces at once.")} on={w.packs.on} onSwitch={(on) => set("packs", { on })}>
        <label className="field max-w-[280px]">
          <span>{t("Pack sizes")}</span>
          <input inputMode="numeric" value={w.packs.options} placeholder="1, 2, 3" onChange={(e) => set("packs", { options: e.target.value })} />
          <small className="soft">{t("Whole numbers 1 to 10, up to 5. Empty: 1, 2, 3.")}</small>
        </label>
      </Block>

      <Problem text={action.error} />
      <div className="row mb-0!">
        <button type="submit" disabled={action.busy || !changed}>
          {action.busy ? t("Saving…") : t("Save product page")}
        </button>
        {changed && !action.busy && <span className="soft">{t("Not saved yet")}</span>}
      </div>
    </form>
  )
}
