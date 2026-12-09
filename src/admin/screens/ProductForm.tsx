import { Ellipsis, Plus, Trash2 } from "lucide-react"
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import { get, post, remove, uploadVideo, type Schemas } from "../api"
import { Photos, type Picture } from "../components/photos"
import { CategoryPicker, ProfitHint, useBarcodeOwner } from "../components/quick-product"
import { PageHead, Segmented, toast } from "../components/ui/kit"
import { paisaToTaka, takaToPaisa } from "../logic/money"
import { MOST_VIDEOS, videoProblem } from "../logic/videos"
import { Field, FieldError, Problem, Sure, useAction, useLoad, type Action } from "../ui"
import { PageDetails } from "./PageDetails"
import { words } from "../lang"

const t = words("products")

/** A variant as typed. */
type Typed = { title: string; price: string; was: string; cost: string; stock: string; barcode: string }
const EMPTY: Typed = { title: "Default", price: "", was: "", cost: "", stock: "", barcode: "" }

function typedFrom(v: Schemas["Variant"]): Typed {
  const money = (paisa: number | null | undefined) => (paisa == null ? "" : paisaToTaka(paisa))
  return { title: v.title, price: paisaToTaka(v.price_paisa), was: money(v.compare_at_paisa), cost: money(v.cost_paisa), stock: v.counted ? String(v.on_hand) : "", barcode: v.barcode ?? "" }
}

/** Turns the typed boxes into what the server takes, or says what is wrong. */
function amounts(typed: Typed) {
  const price = takaToPaisa(typed.price)
  if (price === null) throw new Error(t("Type the price in taka, for example 450 or 199.50"))
  const optional = (text: string, wrong: string) => {
    if (!text.trim()) return null
    const paisa = takaToPaisa(text)
    if (paisa === null) throw new Error(wrong)
    return paisa
  }
  const stock = typed.stock.trim()
  if (stock && !/^\d{1,6}$/.test(stock)) throw new Error(t("Stock is a whole number, or empty for not counted"))
  return {
    price_paisa: price,
    compare_at_paisa: optional(typed.was, t("The old price is not an amount")),
    cost_paisa: optional(typed.cost, t("The cost is not an amount")),
    barcode: typed.barcode.trim() || null,
    stock: stock ? Number(stock) : null,
  }
}

/** What `#/products/...?…` carries: a scanned `barcode` for a new product, `added` once one was just made. */
const asked = () => new URLSearchParams(location.hash.split("?")[1] ?? "")

/** The names the server gives a variant's boxes, after `at` (`variants[0].` inside a new product). */
const VARIANT_BOXES = ["title", "price_paisa", "compare_at_paisa", "cost_paisa", "barcode"] as const

/** Price, cost and stock with the profit line; `more`: the old price and the barcode folded below them. */
function VariantFields({ typed, onChange, named, of, at = "", stockBox = "stock", more = true }: { typed: Typed; onChange: (t: Typed) => void; named: boolean; of: Action; at?: string; stockBox?: string; more?: boolean }) {
  const set = (key: keyof Typed) => (e: ChangeEvent<HTMLInputElement>) => onChange({ ...typed, [key]: e.target.value })
  const box = (name: string) => of.box(at + name)
  const problem = (name: string) => <FieldError of={of} name={at + name} />
  const folded = !!(of.problemAt(at + "compare_at_paisa") || of.problemAt(at + "barcode"))
  return (
    <>
      {named && (
        <Field label={t("Size or kind (for example 500 g, red)")}>
          <input required maxLength={100} value={typed.title} onChange={set("title")} {...box("title")} />
          {problem("title")}
        </Field>
      )}
      <div className="fields">
        <Field label={t("Price (৳)")}>
          <input inputMode="decimal" required value={typed.price} onChange={set("price")} {...box("price_paisa")} />
          {problem("price_paisa")}
        </Field>
        <Field label={t("Cost to you")}>
          <input inputMode="decimal" value={typed.cost} onChange={set("cost")} {...box("cost_paisa")} />
          {problem("cost_paisa")}
        </Field>
        <Field label={t("Stock (empty = not counted)")}>
          <input inputMode="numeric" value={typed.stock} onChange={set("stock")} {...box(stockBox)} />
          {problem(stockBox)}
        </Field>
      </div>
      <ProfitHint price={typed.price} cost={typed.cost} />
      {more && (
        <details className="more" open={folded || undefined}>
          <summary>{t("More options")}</summary>
          <div className="fields">
            <Field label={t("Old price, crossed out")}>
              <input inputMode="decimal" value={typed.was} onChange={set("was")} {...box("compare_at_paisa")} />
              {problem("compare_at_paisa")}
            </Field>
            <Field label={t("Barcode")}>
              <input maxLength={100} value={typed.barcode} onChange={set("barcode")} {...box("barcode")} />
              {problem("barcode")}
            </Field>
          </div>
        </details>
      )}
    </>
  )
}

/** The videos: a short clip of the product in use. Shoppers see them on the product and in the website's video row. */
function Videos({ videos, setVideos, of }: { videos: Picture[]; setVideos: (change: (now: Picture[]) => Picture[]) => void; of: Action }) {
  const [sending, setSending] = useState(false)
  const chosen = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])]
    event.target.value = ""
    const room = MOST_VIDEOS - videos.length
    if (files.length > room) toast(t("Up to {n} videos: the rest were left out.", { n: MOST_VIDEOS }), true)
    const taking = files.slice(0, Math.max(room, 0))
    for (const file of taking) {
      const problem = videoProblem(file)
      if (problem === "big") return toast(t("{name} is over 50 MB. Make it shorter or smaller and try again.", { name: file.name }), true)
      if (problem === "kind") return toast(t("{name} is not an MP4, MOV or WEBM video.", { name: file.name }), true)
    }
    if (taking.length === 0) return
    setSending(true)
    void of
      .run(async () => {
        for (const file of taking) {
          const sent = await uploadVideo(file)
          setVideos((now) => (now.length < MOST_VIDEOS ? [...now, sent] : now))
        }
      })
      .finally(() => setSending(false))
  }
  return (
    <fieldset>
      <legend>{t("Videos (a short clip shoppers can play)")}</legend>
      <div className="photos">
        {videos.map((video) => (
          <figure key={video.path}>
            <video className="video-thumb" src={video.url} controls preload="metadata" muted playsInline />
            <button type="button" className="quiet" onClick={() => setVideos((now) => now.filter((v) => v !== video))}>
              {t("Remove")}
            </button>
          </figure>
        ))}
        {videos.length < MOST_VIDEOS && (
          <label className="photo-add">
            <input type="file" accept="video/mp4,video/quicktime,video/webm,.mp4,.mov,.webm" multiple className="sr-only" aria-label={t("Add videos")} disabled={sending} onChange={chosen} {...of.box("videos")} />
            <span>{sending ? t("Sending…") : t("Add videos")}</span>
            <span className="soft">{t("MP4, MOV or WEBM, up to 50 MB each")}</span>
          </label>
        )}
      </div>
      <FieldError of={of} name="videos" />
    </fieldset>
  )
}

/** Just after a product was added: what the shop's page for it still lacks, with a way there. */
function AddedBanner({ id, onGo }: { id: string; onGo: () => void }) {
  const { data } = useLoad(() => get<Schemas["ProductPageDetails"]>(`/admin/products/${id}/page`), [id])
  if (!data) return null
  const missing = Math.max(9 - data.filled, 0)
  return (
    <p className="done added-banner">
      {t("Product added.")}{" "}
      {missing > 0 && (
        <button type="button" className="link" onClick={onGo}>
          {t("Add the details shoppers read ({n} of 9 missing)", { n: missing })}
        </button>
      )}
    </p>
  )
}

export function ProductForm({ id }: { id: string | null }) {
  const found = useLoad(async () => (id ? (await get<Schemas["ProductOne"]>(`/admin/products/${id}`)).product : null), [id])
  const [title, setTitle] = useState("")
  const [description, setDescription] = useState("")
  const [published, setPublished] = useState(true)
  const [chosen, setChosen] = useState<string[]>([])
  const [pictures, setPictures] = useState<Picture[]>([])
  const [videos, setVideos] = useState<Picture[]>([])
  const [first, setFirst] = useState<Typed>(() => ({ ...EMPTY, barcode: id ? "" : (asked().get("barcode") ?? "") }))
  const [expiry, setExpiry] = useState("")
  const [saved, setSaved] = useState("")
  const [tab, setTab] = useState<"details" | "price" | "page">("details")
  // a one-size product's price and stock are on the first tab; "another size" opens the sizes tab
  const [one, setOne] = useState<Typed>(EMPTY)
  const [askedSizes, setAskedSizes] = useState(false)
  const [justAdded] = useState(() => !!id && asked().has("added"))
  const name = useRef<HTMLInputElement>(null)
  const code = useRef<HTMLInputElement>(null)
  const main = useRef<HTMLFormElement>(null)
  const details = useRef<HTMLDivElement>(null)
  const owner = useBarcodeOwner(id ? "" : first.barcode)
  // a new product's own price and stock boxes are its first variant's
  const action = useAction(["title", "description", "images", "videos", "category_ids", ...(id ? ["price_paisa", "compare_at_paisa", "cost_paisa", "barcode", "count"] : [...VARIANT_BOXES, "stock"].map((box) => `variants[0].${box}`).concat("expiry"))])
  const { busy, error, run } = action
  const product = found.data

  useEffect(() => {
    if (!product) return
    setTitle(product.title)
    setDescription(product.description ?? "")
    setPublished(product.status === "published")
    setChosen(product.categories.map((c) => c.id))
    setPictures(product.images.map(({ path, url }) => ({ path, url })))
    setVideos(product.videos.map(({ path, url }) => ({ path, url })))
    const only = product.variants.length === 1 ? product.variants[0] : undefined
    if (only && only.title === "Default") setOne(typedFrom(only))
  }, [product])

  // a reload of this page should not say "added" again
  useEffect(() => {
    if (justAdded) history.replaceState(null, "", `#/products/${id}`)
  }, [justAdded, id])

  const lone = product && product.variants.length === 1 ? product.variants[0] : undefined
  const inline = lone && lone.title === "Default" && !askedSizes ? lone : undefined

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const another = (event.nativeEvent as SubmitEvent).submitter?.dataset.another === "yes"
    setSaved("")
    void run(async () => {
      const about = {
        title,
        description: description.trim() || null,
        status: published ? "published" : "draft",
        category_ids: chosen,
        images: pictures.map((p) => p.path),
        videos: videos.map((v) => v.path),
      } satisfies Schemas["ProductChange"]
      if (id) {
        await post(`/admin/products/${id}`, about)
        if (inline) {
          const { stock, ...money } = amounts(one)
          await post(`/admin/variants/${inline.id}`, { title: one.title, ...money } satisfies Schemas["VariantChange"])
          // a count is recorded only when it was really changed, so that saving does not recount the shelf
          if (stock !== (inline.counted ? inline.on_hand : null)) await post(`/admin/variants/${inline.id}/stock`, { count: stock } satisfies Schemas["StockCount"])
        }
        setSaved(t("Saved."))
        found.again()
        return
      }
      const { stock, ...money } = amounts(first)
      const made = await post<Schemas["ProductOne"]>("/admin/products", {
        ...about,
        expiry: expiry || null,
        variants: [{ title: "Default", ...money, stock }],
      } satisfies Schemas["NewProduct"])
      if (!another) {
        location.hash = `#/products/${made.product.id}?added=1`
        return
      }
      // the next one of the same delivery: same categories and website choice, everything else empty
      toast(t("Added: {name}", { name: made.product.title }))
      setTitle("")
      setDescription("")
      setPictures([])
      setVideos([])
      setFirst(EMPTY)
      setExpiry("")
      code.current?.focus()
    })
  }

  if (id && !product) return found.error ? <Problem text={found.error} /> : <p>{t("Loading…")}</p>

  const goToDetails = () => setTab("page")

  return (
    <>
      <p>
        <a href="#/products">← {t("Products")}</a>
      </p>
      <PageHead inner title={id ? t("Edit product") : t("Add product")} />
      {id && justAdded && <AddedBanner id={id} onGo={goToDetails} />}
      {id && <Segmented label={t("Sections of this product")} value={tab} onChange={setTab} options={[["details", t("Details")], ...(!inline ? ([["price", t("Sizes and prices")]] as const) : []), ["page", t("Shop page")]]} />}
      <form ref={main} onSubmit={save} hidden={!!id && tab !== "details"}>
        <div className={id ? "product-grid" : undefined}>
          <div className={id ? "product-main" : undefined}>
            <div className={id ? undefined : "fields name-and-code"}>
              {!id && (
                <Field label={t("Barcode (scan the pack, or skip)")}>
                  <input
                    ref={code}
                    data-scan="product"
                    maxLength={64}
                    onKeyDown={(e) => {
                      // a scanner presses Enter after the code: that only moves on to the next box
                      if (e.key !== "Enter") return
                      e.preventDefault()
                      if (!title.trim()) name.current?.focus()
                      else main.current?.querySelector<HTMLInputElement>('input[inputmode="decimal"]')?.focus()
                    }}
                    autoFocus={!first.barcode}
                    value={first.barcode}
                    onChange={(e) => setFirst({ ...first, barcode: e.target.value })}
                    {...action.box("variants[0].barcode")}
                  />
                  <FieldError of={action} name="variants[0].barcode" />
                  {owner && <span className="profit-hint bad" role="alert">{t("Already in the shop: {name}. Find it in Inventory instead.", { name: owner })}</span>}
                </Field>
              )}
              <Field label={t("Name")}>
                <input ref={name} required maxLength={200} autoFocus={!id && !!first.barcode} value={title} onChange={(e) => setTitle(e.target.value)} {...action.box("title")} />
                <FieldError of={action} name="title" />
              </Field>
            </div>

            {!id && <VariantFields typed={first} onChange={setFirst} named={false} of={action} at="variants[0]." more={false} />}

            <Photos pictures={pictures} setPictures={setPictures} of={action} />
            <Videos videos={videos} setVideos={setVideos} of={action} />

            {inline && (
              <fieldset>
                <legend>{t("Price and stock")}</legend>
                <VariantFields typed={one} onChange={setOne} named={false} of={action} stockBox="count" />
                {inline.reserved > 0 && <p className="soft">{t("{n} held for orders", { n: inline.reserved })}</p>}
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    setAskedSizes(true)
                    setTab("price")
                  }}
                >
                  {t("Add another size or kind")}
                </button>
              </fieldset>
            )}

            {id && (
              <Field label={t("About this product")}>
                <textarea rows={5} maxLength={20000} value={description} onChange={(e) => setDescription(e.target.value)} {...action.box("description")} />
                <FieldError of={action} name="description" />
              </Field>
            )}
          </div>

          <div className={id ? "product-side" : undefined}>
            <label className="check">
              <input type="checkbox" checked={published} onChange={(e) => setPublished(e.target.checked)} />
              {t("Show on the website")}
            </label>
            <CategoryPicker chosen={chosen} onChange={setChosen} compact={!!id} />
            <FieldError of={action} name="category_ids" />
          </div>
        </div>

        {!id && (
          <details className="more" open={!!action.problemAt("description") || !!action.problemAt("expiry") || !!action.problemAt("variants[0].compare_at_paisa") || undefined}>
            <summary>{t("More options")}</summary>
            <Field label={t("About this product")}>
              <textarea rows={4} maxLength={20000} value={description} onChange={(e) => setDescription(e.target.value)} {...action.box("description")} />
              <FieldError of={action} name="description" />
            </Field>
            <div className="fields">
              <Field label={t("Old price, crossed out")}>
                <input inputMode="decimal" value={first.was} onChange={(e) => setFirst({ ...first, was: e.target.value })} {...action.box("variants[0].compare_at_paisa")} />
                <FieldError of={action} name="variants[0].compare_at_paisa" />
              </Field>
              <Field label={t("Expiry month on the pack")}>
                <input type="month" value={expiry} onChange={(e) => setExpiry(e.target.value)} {...action.box("expiry")} />
                <FieldError of={action} name="expiry" />
              </Field>
            </div>
          </details>
        )}

        <div className={id ? "save-bar" : undefined}>
          <Problem text={error} />
          {saved && <p className="done">{saved}</p>}
          <div className="row">
            <button type="submit" disabled={busy}>
              {busy ? t("Please wait…") : id ? t("Save changes") : t("Add product")}
            </button>
            {!id && (
              <button type="submit" className="quiet" data-another="yes" disabled={busy}>
                {t("Save and add another")}
              </button>
            )}
          </div>
        </div>

        {id && (
          <p>
            <Sure
              label={t("Remove this product")}
              ask={t("Tap again to remove it")}
              disabled={busy}
              onYes={() =>
                run(async () => {
                  await remove(`/admin/products/${id}`)
                  location.hash = "#/products"
                })
              }
            />
          </p>
        )}
      </form>

      {id && product && tab === "price" && <Sizes key={JSON.stringify(product.variants)} product={id} variants={product.variants} addNew={askedSizes} onChange={found.again} />}
      {id && tab === "page" && (
        <div ref={details} className="scroll-mt-4">
          <PageDetails product={id} />
        </div>
      )}
    </>
  )
}

type Row = { key: string; id: string | null; typed: Typed; base: Typed | null; reserved: number; more: boolean }
let nextRow = 0
const blankRow = (): Row => ({ key: `new${++nextRow}`, id: null, typed: { ...EMPTY, title: "" }, base: null, reserved: 0, more: false })
const sameTyped = (a: Typed, b: Typed) => JSON.stringify(a) === JSON.stringify(b)

/** All sizes and kinds of a product as one table: name, price, cost, stock on a row, one Save for every change. */
function Sizes({ product, variants, addNew, onChange }: { product: string; variants: Schemas["Variant"][]; addNew: boolean; onChange: () => void }) {
  const [rows, setRows] = useState<Row[]>(() => [
    ...variants.map((v): Row => ({ key: v.id, id: v.id, typed: typedFrom(v), base: typedFrom(v), reserved: v.reserved, more: false })),
    ...(addNew ? [blankRow()] : []),
  ])
  const { busy, error, run } = useAction()
  const change = (key: string, patch: Partial<Typed>) => setRows((now) => now.map((row) => (row.key === key ? { ...row, typed: { ...row.typed, ...patch } } : row)))
  const kept = rows.filter((row) => row.id).length

  const save = (event: FormEvent) => {
    event.preventDefault()
    let created = false
    void run(async () => {
      try {
        for (const row of rows) {
          const label = row.typed.title.trim() || t("New size or kind")
          try {
            if (row.id && row.base) {
              if (sameTyped(row.typed, row.base)) continue
              const { stock, ...money } = amounts(row.typed)
              await post(`/admin/variants/${row.id}`, { title: row.typed.title, ...money } satisfies Schemas["VariantChange"])
              // a count is recorded only when it was really changed, so that saving a price does not recount the shelf
              if (row.typed.stock.trim() !== row.base.stock) await post(`/admin/variants/${row.id}/stock`, { count: stock } satisfies Schemas["StockCount"])
            } else {
              if (sameTyped(row.typed, { ...EMPTY, title: "" })) continue
              if (!row.typed.title.trim()) throw new Error(t("Give the new size or kind a name"))
              await post(`/admin/products/${product}/variants`, { title: row.typed.title, ...amounts(row.typed) } satisfies Schemas["NewVariant"])
              created = true
            }
          } catch (problem) {
            throw new Error(`${label}: ${problem instanceof Error ? problem.message : t("could not be saved")}`)
          }
        }
        toast(t("Sizes and prices saved"))
        onChange()
      } catch (problem) {
        // a new size that did get made is on the server now: show the list as it is
        if (created) onChange()
        throw problem
      }
    })
  }

  return (
    <form className="card" onSubmit={save}>
      <div className="sizes-head" aria-hidden>
        <span>{t("Size or kind")}</span>
        <span>{t("Price (৳)")}</span>
        <span>{t("Cost to you")}</span>
        <span>{t("Stock (empty = not counted)")}</span>
        <span />
      </div>
      {rows.map((row) => (
        <div key={row.key} className="sizes-row">
          <label className="field">
            <span>{t("Size or kind")}</span>
            <input required={!!row.id} maxLength={100} value={row.typed.title} placeholder={row.id ? undefined : t("for example 500 g, red")} onChange={(e) => change(row.key, { title: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("Price (৳)")}</span>
            <input inputMode="decimal" required={!!row.id} value={row.typed.price} onChange={(e) => change(row.key, { price: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("Cost to you")}</span>
            <input inputMode="decimal" value={row.typed.cost} onChange={(e) => change(row.key, { cost: e.target.value })} />
          </label>
          <label className="field">
            <span>{t("Stock (empty = not counted)")}</span>
            <input inputMode="numeric" value={row.typed.stock} placeholder={t("not counted")} onChange={(e) => change(row.key, { stock: e.target.value })} />
            {row.reserved > 0 && <small className="soft">{t("{n} held for orders", { n: row.reserved })}</small>}
          </label>
          <div className="flex items-center gap-1">
            <button type="button" className="quiet" aria-expanded={row.more} aria-label={t("More options")} onClick={() => setRows((now) => now.map((r) => (r.key === row.key ? { ...r, more: !r.more } : r)))}>
              <Ellipsis size={16} aria-hidden />
            </button>
            {row.id ? (
              kept > 1 && <Sure label={<Trash2 size={16} aria-hidden />} name={t("Remove this size or kind")} ask={t("Sure?")} disabled={busy} onYes={() => run(async () => (await remove(`/admin/variants/${row.id}`), onChange()))} />
            ) : (
              <button type="button" className="quiet" aria-label={t("Remove this size or kind")} onClick={() => setRows((now) => now.filter((r) => r.key !== row.key))}>
                <Trash2 size={16} aria-hidden />
              </button>
            )}
          </div>
          {row.more && (
            <div className="sizes-more">
              <label className="field">
                <span>{t("Old price, crossed out")}</span>
                <input inputMode="decimal" value={row.typed.was} onChange={(e) => change(row.key, { was: e.target.value })} />
              </label>
              <label className="field">
                <span>{t("Barcode")}</span>
                <input maxLength={100} value={row.typed.barcode} onChange={(e) => change(row.key, { barcode: e.target.value })} />
              </label>
              <ProfitHint price={row.typed.price} cost={row.typed.cost} />
            </div>
          )}
        </div>
      ))}
      <button type="button" className="quiet" onClick={() => setRows((now) => [...now, blankRow()])}>
        <Plus size={16} aria-hidden /> {t("Add another size or kind")}
      </button>
      <div className="save-bar">
        <Problem text={error} />
        <div className="row">
          <button type="submit" disabled={busy}>
            {busy ? t("Please wait…") : t("Save sizes and prices")}
          </button>
        </div>
      </div>
    </form>
  )
}
