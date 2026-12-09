// Bundles (spec/08 §2.19): several products sold together at one price, a percentage off their normal prices or one
// price in whole taka. The server works out what each line costs when the website, the bag or the order reads it, so a
// change counts at once; the price box here is only a preview of the same sum.

import { Boxes, Camera, PackageX, Pencil, Plus, Power, Trash2, X } from "lucide-react"
import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"
import { get, post, remove, upload, type Schemas } from "../api"
import { Badge, Drawer, Loading, Nothing, PageHead, StatTabs, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { shrink } from "../logic/pictures"
import { Problem, Sure, useAction, useLoad } from "../ui"
import { num, words as wordsFor } from "../lang"

const t = wordsFor("bundles")

type Bundle = Schemas["Bundle"]
type Deal = "percent" | "fixed_price"
type Filter = "all" | "live" | "off" | "out"
/** A part being chosen: what the server needs, and what the screen shows. */
type Chosen = { variant_id: string; quantity: number; title: string; variant: string; thumbnail: string | null; price_paisa: number }

const THEMES: [string, string][] = [
  ["green", "Green"],
  ["lime", "Lime"],
  ["rose", "Rose"],
  ["sky", "Sky"],
  ["sun", "Sun"],
  ["cobalt", "Blue"],
  ["ink", "Black"],
]

const STATUS: Record<string, [string, "good" | "warn" | "bad" | "plain"]> = {
  live: ["Live", "good"],
  scheduled: ["Starts later", "warn"],
  ended: ["Ended", "bad"],
  off: ["Off", "plain"],
}

/** `2026-12-01T10:00` for a `datetime-local` box, in this computer's time. */
function forBox(iso: string | null | undefined): string {
  if (!iso) return ""
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromBox = (typed: string) => (typed ? new Date(typed).toISOString() : null)

const dealWords = (b: Bundle) => (b.deal === "percent" ? t("{n}% off", { n: b.percent ?? 0 }) : t("{amount} for all", { amount: takaShown(b.price_paisa ?? 0) }))

export function Bundles() {
  const { data, error, again } = useLoad(() => get<Schemas["Bundles"]>("/admin/bundles"), [])
  const [editing, setEditing] = useState<Bundle | "new" | null>(null)
  const [filter, setFilter] = useState<Filter>("all")
  const all = data?.bundles ?? []
  const shown = all.filter((b) => filter === "all" || (filter === "out" ? !b.in_stock : filter === "live" ? b.status === "live" : b.status !== "live"))

  return (
    <>
      <PageHead title={t("Bundles")} icon={Boxes} sub={t("Products sold together at a lower price than bought one by one. The website shows the live ones.")}>
        <button type="button" onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden /> {t("New bundle")}
        </button>
      </PageHead>

      {data && all.length > 0 && (
        <StatTabs
          label={t("Bundles by status")}
          value={filter}
          onChange={setFilter}
          items={[
            { key: "all", label: t("Bundles"), count: all.length, hint: t("all of them"), icon: Boxes, tone: "plain" },
            { key: "live", label: t("Live"), count: all.filter((b) => b.status === "live").length, hint: t("on the website now"), icon: Power, tone: "good" },
            { key: "off", label: t("Not live"), count: all.filter((b) => b.status !== "live").length, hint: t("off, later or ended"), icon: Power, tone: "plain" },
            { key: "out", label: t("Out of stock"), count: all.filter((b) => !b.in_stock).length, hint: t("a product ran out"), icon: PackageX, tone: all.some((b) => !b.in_stock) ? "bad" : "good" },
          ]}
        />
      )}

      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && all.length === 0 && (
        <Nothing icon={Boxes} title={t("No bundles yet")}>
          {t("Put 2 to 8 products together at one price. Press New bundle.")}
        </Nothing>
      )}
      {data && all.length > 0 && shown.length === 0 && <Nothing icon={Boxes} title={t("None here")} />}
      {shown.length > 0 && (
        <div className="card table-card">
          <div className="thead bundles-grid" aria-hidden>
            <span>{t("Bundle")}</span>
            <span>{t("Products")}</span>
            <span className="num">{t("Normal")}</span>
            <span className="num">{t("Bundle price")}</span>
            <span>{t("Status")}</span>
            <span>{t("On")}</span>
            <span />
          </div>
          {shown.map((bundle) => (
            <Row key={bundle.id} bundle={bundle} onEdit={() => setEditing(bundle)} onChanged={again} />
          ))}
        </div>
      )}
      <p className="soft">
        {t("The bundle price always starts from today's normal prices. A sale does not lower a bundle further; a bundle that a sale makes dearer than buying the products one by one is taken off the website until the sale ends. A discount code comes off the bundle price. Orders already placed keep their prices.")}
      </p>

      {editing && (
        <Editor
          key={editing === "new" ? "new" : editing.id}
          bundle={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null)
            again()
          }}
        />
      )}
    </>
  )
}

function Row({ bundle, onEdit, onChanged }: { bundle: Bundle; onEdit: () => void; onChanged: () => void }) {
  const action = useAction()
  const [label, tone] = STATUS[bundle.status] ?? ["Off", "plain"]
  const toggle = () =>
    action.run(async () => {
      await post<Schemas["BundleOne"]>(`/admin/bundles/${bundle.id}`, { active: !bundle.active } satisfies Schemas["BundleChange"])
      toast(bundle.active ? t("{name} is off the website.", { name: bundle.title }) : t("{name} is on again.", { name: bundle.title }))
      onChanged()
    })
  const drop = () =>
    action.run(async () => {
      await remove(`/admin/bundles/${bundle.id}`)
      toast(t("{name} deleted. Placed orders keep their prices.", { name: bundle.title }))
      onChanged()
    })
  const price = bundle.priced ? (
    <>
      <strong>{takaShown(bundle.priced.total_paisa)}</strong> <Badge tone="good">−{num(bundle.priced.saving_percent)}%</Badge>
    </>
  ) : (
    <span className="text-(--tx3)">—</span>
  )
  return (
    <div className="trow bundles-grid" data-bundle={bundle.title}>
      <span className="min-w-0">
        <button type="button" className="ui-reset block max-w-full truncate text-left font-semibold" onClick={onEdit}>
          {bundle.title}
        </button>
        <span className="block truncate text-[13px] text-(--tx3)">
          {dealWords(bundle)}
        </span>
        <span className="only-narrow block text-[13px] text-(--tx2)">
          {t("{n} products", { n: bundle.items.length })} · {bundle.priced ? t("{price} instead of {was}", { price: takaShown(bundle.priced.total_paisa), was: takaShown(bundle.priced.original_paisa) }) : t("no price")} · {t(label)}
        </span>
        {bundle.problem && <span className="block text-[13px] text-(--bad)">{bundle.problem}</span>}
        {!bundle.in_stock && <span className="block text-[13px] text-(--warn)">{t("Out of stock: a product ran out")}</span>}
        {action.error && <span className="block text-[13px] text-(--bad)">{action.error}</span>}
      </span>
      <span className="only-wide flex -space-x-2">
        {bundle.items.map((part) =>
          part.thumbnail ? (
            <img key={part.variant_id} src={part.thumbnail} alt={part.product_title} title={`${num(part.quantity)} × ${part.product_title}`} className="h-9 w-9 rounded-full border-2 border-(--card) object-cover" />
          ) : (
            <span key={part.variant_id} title={`${num(part.quantity)} × ${part.product_title}`} className="grid h-9 w-9 place-items-center rounded-full border-2 border-(--card) bg-(--hv) text-[12px] font-semibold">
              {part.product_title.slice(0, 1).toUpperCase()}
            </span>
          ),
        )}
      </span>
      <span className="only-wide num text-(--tx2)">{bundle.priced ? takaShown(bundle.priced.original_paisa) : "—"}</span>
      <span className="only-wide num">{price}</span>
      <span className="only-wide">
        <Badge tone={tone}>{t(label)}</Badge>
      </span>
      <span className="ui-reset">
        <button
          type="button"
          role="switch"
          aria-checked={bundle.active}
          aria-label={t("{name} on", { name: bundle.title })}
          disabled={action.busy}
          onClick={toggle}
          className={cn("relative block h-[24px] w-[42px] rounded-full bg-(--bd2) transition-colors", bundle.active && "bg-(--good)")}
        >
          <span className={cn("absolute top-[3px] left-[3px] h-[18px] w-[18px] rounded-full bg-white shadow transition-all", bundle.active && "left-[21px]")} />
        </button>
      </span>
      <span className="flex justify-end gap-1">
        <button type="button" className="quiet px-2.5!" aria-label={t("Change {name}", { name: bundle.title })} onClick={onEdit}>
          <Pencil size={15} aria-hidden />
        </button>
        <Sure label={<Trash2 size={15} aria-hidden />} name={t("Delete {name}", { name: bundle.title })} ask={t("Delete?")} disabled={action.busy} onYes={drop} />
      </span>
    </div>
  )
}

/** The preview of the server's sum: the parts at their normal prices, and the bundle's price. */
function preview(parts: Chosen[], deal: Deal, typedPaisa: number | null): { original: number; total: number } | null {
  const original = parts.reduce((sum, p) => sum + p.price_paisa * p.quantity, 0)
  if (parts.length < 2 || original <= 0 || typedPaisa === null) return null
  if (deal === "fixed_price") return { original, total: typedPaisa }
  const keep = 100 - Math.min(Math.round(typedPaisa / 100), 90)
  // whole taka, half up, like the server (whole numbers only)
  return { original, total: Math.floor((original * keep * 2 + 10000) / 20000) * 100 }
}

function Editor({ bundle, onClose, onDone }: { bundle: Bundle | null; onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(bundle?.title ?? "")
  const [description, setDescription] = useState(bundle?.description ?? "")
  const [badge, setBadge] = useState(bundle?.badge ?? "")
  const [theme, setTheme] = useState(bundle?.theme ?? "green")
  const [deal, setDeal] = useState<Deal>(bundle?.deal === "fixed_price" ? "fixed_price" : "percent")
  const [typed, setTyped] = useState(bundle ? (bundle.deal === "fixed_price" ? paisaToTaka(bundle.price_paisa ?? 0) : String(bundle.percent ?? "")) : "")
  const [active, setActive] = useState(bundle?.active ?? true)
  const [starts, setStarts] = useState(forBox(bundle?.starts_at))
  const [ends, setEnds] = useState(forBox(bundle?.ends_at))
  const [image, setImage] = useState<{ path: string; url: string } | null>(bundle?.image && bundle.image_url ? { path: bundle.image, url: bundle.image_url } : null)
  const [parts, setParts] = useState<Chosen[]>(
    bundle?.items.map((p) => ({
      variant_id: p.variant_id,
      quantity: p.quantity,
      title: p.gone ? t("{name} (deleted product)", { name: p.product_title }) : p.product_title,
      variant: p.variant_title,
      thumbnail: p.thumbnail ?? null,
      price_paisa: p.regular_paisa,
    })) ?? [],
  )
  // the same key until it is saved: pressing again after a lost connection does not make it twice
  const [key] = useState(newKey)
  const action = useAction()

  const paisa = takaToPaisa(typed)
  const amountProblem = !typed.trim()
    ? deal === "percent"
      ? t("Type the % off")
      : t("Type the bundle price")
    : paisa === null || paisa < 100 || paisa % 100 !== 0
      ? t("Type a whole number, 1 or more")
      : deal === "percent" && paisa > 9000
        ? t("More than 90% off is not allowed here")
        : ""
  const box = preview(parts, deal, amountProblem ? null : paisa)
  const problem =
    title.trim().length < 2
      ? t("Give the bundle a name")
      : parts.length < 2
        ? t("Choose at least 2 products")
        : parts.length > 8
          ? t("A bundle has at most 8 products")
          : amountProblem
            ? amountProblem
            : box && box.total >= box.original
              ? t("The bundle must cost less than its products bought one by one")
              : starts && ends && new Date(ends) <= new Date(starts)
                ? t("The end must be after the start")
                : ""

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    action.run(async () => setImage(await upload(await shrink(file))))
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (problem || paisa === null) return
    const fields = {
      title: title.trim(),
      description: description.trim() || null,
      badge: badge.trim() || null,
      image: image?.path ?? null,
      theme,
      deal,
      ...(deal === "percent" ? { percent: paisa / 100 } : { price_paisa: paisa }),
      active,
      starts_at: fromBox(starts),
      ends_at: fromBox(ends),
      items: parts.map((p) => ({ variant_id: p.variant_id, quantity: p.quantity })),
    }
    action.run(async () => {
      const done = bundle
        ? (await post<Schemas["BundleOne"]>(`/admin/bundles/${bundle.id}`, fields satisfies Schemas["BundleChange"])).bundle
        : (await post<Schemas["BundleAdded"]>("/admin/bundles", { ...fields, key } satisfies Schemas["NewBundle"])).bundle
      toast(done.priced ? t("{name} saved: {price} instead of {was}.", { name: done.title, price: takaShown(done.priced.total_paisa), was: takaShown(done.priced.original_paisa) }) : `${t("{name} saved.", { name: done.title })} ${done.problem ?? ""}`)
      onDone()
    })
  }

  const drop = () =>
    action.run(async () => {
      if (!bundle) return
      await remove(`/admin/bundles/${bundle.id}`)
      toast(t("{name} deleted.", { name: bundle.title }))
      onDone()
    })

  return (
    <Drawer title={bundle ? bundle.title : t("New bundle")} sub={t("2 to 8 products at one price")} wide onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <label className="field mb-0! min-w-[220px] flex-1">
            <span>{t("Name")}</span>
            <input value={title} maxLength={120} placeholder={t("Tea set")} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field mb-0! w-[160px]">
            <span>{t("Badge (optional)")}</span>
            <input value={badge} maxLength={40} placeholder={t("Best value")} onChange={(e) => setBadge(e.target.value)} />
          </label>
          <label className="field mb-0! w-[140px]">
            <span>{t("Colour")}</span>
            <select value={theme} onChange={(e) => setTheme(e.target.value)}>
              {THEMES.map(([value, name]) => (
                <option key={value} value={value}>
                  {t(name)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="field mb-0!">
          <span>{t("Short description (optional)")}</span>
          <textarea rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
        </label>

        <div className="flex flex-wrap items-end gap-3">
          <label className="field mb-0! w-[230px]">
            <span>{t("Price")}</span>
            <select value={deal} onChange={(e) => setDeal(e.target.value as Deal)}>
              <option value="percent">{t("% off the normal total")}</option>
              <option value="fixed_price">{t("One bundle price (৳)")}</option>
            </select>
          </label>
          <label className="field mb-0! w-[130px]">
            <span>{deal === "percent" ? t("% off") : t("Bundle price (৳)")}</span>
            <input inputMode="numeric" value={typed} placeholder={deal === "percent" ? "10" : "500"} onChange={(e) => setTyped(e.target.value)} />
          </label>
          <label className="field mb-0!">
            <span>{t("Starts (empty: now)")}</span>
            <input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} />
          </label>
          <label className="field mb-0!">
            <span>{t("Ends (empty: never)")}</span>
            <input type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} />
          </label>
          <label className="check mb-2">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> {t("Active (on the website)")}
          </label>
        </div>

        <div className="flex items-center gap-3">
          {image ? <img src={image.url} alt="" className="h-16 w-16 rounded-[12px] object-cover" /> : <span className="grid h-16 w-16 place-items-center rounded-[12px] bg-(--hv) text-(--tx3)"><Camera size={20} aria-hidden /></span>}
          <label className="button quiet cursor-pointer">
            {image ? t("Change picture") : t("Add a picture (optional)")}
            <input type="file" accept="image/*" className="sr-only" onChange={pick} />
          </label>
          {image && (
            <button type="button" className="quiet" onClick={() => setImage(null)}>
              {t("Remove picture")}
            </button>
          )}
        </div>

        <h3 className="m-0! mt-1!">{t("Products in this bundle")}</h3>
        {parts.length > 0 && (
          <div className="card table-card m-0!">
            {parts.map((part) => (
              <div key={part.variant_id} className="trow bundle-part-grid">
                {part.thumbnail ? <img src={part.thumbnail} alt="" className="h-10 w-10 rounded-[10px] object-cover" /> : <span className="h-10 w-10 rounded-[10px] bg-(--hv)" />}
                <span className="min-w-0">
                  <strong className="block truncate">{part.title}</strong>
                  <span className="block truncate text-[13px] text-(--tx3)">
                    {part.variant} · {t("{amount} each", { amount: takaShown(part.price_paisa) })}
                  </span>
                </span>
                <input
                  type="number"
                  min={1}
                  max={20}
                  aria-label={t("Pieces of {name}", { name: part.title })}
                  className="w-[72px]!"
                  value={part.quantity}
                  onChange={(e) => {
                    const quantity = Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 1)))
                    setParts(parts.map((p) => (p.variant_id === part.variant_id ? { ...p, quantity } : p)))
                  }}
                />
                <button type="button" className="quiet px-2.5!" aria-label={t("Take {name} out", { name: part.title })} onClick={() => setParts(parts.filter((p) => p.variant_id !== part.variant_id))}>
                  <X size={15} aria-hidden />
                </button>
              </div>
            ))}
          </div>
        )}
        {parts.length < 8 && <Finder chosen={parts} onAdd={(one) => setParts([...parts, one])} />}

        {box && (
          <p className="m-0 rounded-[12px] bg-(--hv) px-3 py-2">
            <span className="text-(--tx2) line-through">{takaShown(box.original)}</span> → <strong>{takaShown(box.total)}</strong>
            {box.total < box.original && <span className="text-(--good)"> · {t("saves {amount}", { amount: takaShown(box.original - box.total) })}</span>}
            <span className="block text-[13px] text-(--tx3)">{t("From today's normal prices. The shop shares the price over the products to the paisa.")}</span>
          </p>
        )}

        {(title || typed || parts.length > 0) && problem && <p className="m-0 text-[13px] text-(--bad)">{problem}</p>}
        <Problem text={action.error} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={!!problem || action.busy}>
            {bundle ? t("Save changes") : t("Save bundle")}
          </button>
          <button type="button" className="quiet" onClick={onClose}>
            {t("Cancel")}
          </button>
          {bundle && (
            <span className="ml-auto">
              <Sure label={t("Delete bundle")} ask={t("Delete this bundle?")} disabled={action.busy} onYes={drop} />
            </span>
          )}
        </div>
      </form>
    </Drawer>
  )
}

/** Find a product and add one of its variants. */
function Finder({ chosen, onAdd }: { chosen: Chosen[]; onAdd: (one: Chosen) => void }) {
  const [typed, setTyped] = useState("")
  const [found, setFound] = useState<Chosen[]>([])
  useEffect(() => {
    const words = typed.trim()
    if (words.length < 2) return setFound([])
    const timer = setTimeout(async () => {
      try {
        const data = await get<Schemas["ProductList"]>(`/admin/products?limit=8&q=${encodeURIComponent(words)}`)
        setFound(
          data.products.flatMap((p) =>
            p.variants.map((v) => ({ variant_id: v.id, quantity: 1, title: p.title, variant: v.title, thumbnail: p.images[0]?.url ?? null, price_paisa: v.price_paisa })),
          ),
        )
      } catch {
        setFound([])
      }
    }, 200)
    return () => clearTimeout(timer)
  }, [typed])
  const add = (one: Chosen) => {
    if (!chosen.some((c) => c.variant_id === one.variant_id)) onAdd(one)
    setTyped("")
  }
  return (
    <div className="relative">
      <input type="search" aria-label={t("Search products to add")} placeholder={t("Search products to add")} value={typed} onChange={(e) => setTyped(e.target.value)} />
      {found.length > 0 && (
        <ul className="buy-found" role="listbox" aria-label={t("Products found")}>
          {found.map((one) => {
            const already = chosen.some((c) => c.variant_id === one.variant_id)
            return (
              <li key={one.variant_id}>
                <button type="button" className="ui-reset" disabled={already} onClick={() => add(one)}>
                  <span className="min-w-0 flex-1 truncate">
                    {one.title} <span className="text-(--tx3)">· {one.variant}</span>
                  </span>
                  <span className="text-(--tx2)">{already ? t("in the bundle") : takaShown(one.price_paisa)}</span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
