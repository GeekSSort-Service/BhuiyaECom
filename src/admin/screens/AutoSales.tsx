// Automatic sales (spec/08 §2.7): prices that drop by themselves for a while, without a code. A percentage or an amount
// off the whole shop, a category or chosen products, with an optional start and end. The server works out each price
// when the website, the bag or the order reads it, so nothing needs refreshing; this screen only says what to do.

import { Pencil, Tag, Trash2, X } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Badge, Loading, Nothing, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { known, locale, words } from "../lang"

const t = words("autosales")

type Sale = Schemas["AutomaticSale"]
type Kind = "percent" | "fixed"
type Scope = "all" | "category" | "products"
type Named = { id: string; name: string }

const takesOff = (sale: Sale) => (sale.kind === "percent" ? t("{percent}% off", { percent: sale.percent ?? 0 }) : t("{amount} off", { amount: takaShown(sale.amount_paisa ?? 0) }))

const where = (sale: Sale) =>
  sale.scope === "all" ? t("the whole shop") : (sale.scope === "category" ? sale.categories : sale.products).map((n) => n.name).join(", ")

const STATUS: Record<string, [string, "good" | "warn" | "bad" | "plain"]> = {
  live: ["Live", "good"],
  scheduled: ["Starts later", "warn"],
  ended: ["Ended", "bad"],
  off: ["Off", "plain"],
}

/** A moment as the owner reads it, in Dhaka. */
const when = (iso: string) => new Date(iso).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" })

/** `2026-12-01T10:00` for a `datetime-local` box, in this computer's time. */
function forBox(iso: string | null | undefined): string {
  if (!iso) return ""
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const fromBox = (typed: string) => (typed ? new Date(typed).toISOString() : null)

/** What to send for "takes off", or the words for what is wrong with it. */
function value(kind: Kind, typed: string): { percent?: number; amount_paisa?: number } | string {
  if (!typed.trim()) return t("Type how much it takes off")
  const paisa = takaToPaisa(typed)
  if (paisa === null || paisa < 100 || paisa % 100 !== 0) return t("Type a whole number, 1 or more")
  if (kind === "percent") return paisa > 9000 ? t("A sale of more than 90% is not allowed here") : { percent: paisa / 100 }
  return { amount_paisa: paisa }
}

export function AutoSales() {
  const { data, error, again } = useLoad(() => get<Schemas["AutomaticSales"]>("/admin/sales"), [])
  const [editing, setEditing] = useState<Sale | null>(null)
  const [adding, setAdding] = useState(false)

  return (
    <>
      {!adding && !editing && (
        <div className="mb-3 flex justify-end">
          <button type="button" onClick={() => setAdding(true)}>
            {t("New sale")}
          </button>
        </div>
      )}
      {(adding || editing) && (
        <SaleForm
          key={editing?.id ?? "new"}
          sale={editing}
          onDone={() => {
            setAdding(false)
            setEditing(null)
            again()
          }}
          onCancel={() => {
            setAdding(false)
            setEditing(null)
          }}
        />
      )}
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && data.sales.length === 0 && (
        <Nothing icon={Tag} title={t("No automatic sales yet")}>
          {t("Start one: the website shows the sale price with the regular price crossed out, and checkout charges it.")}
        </Nothing>
      )}
      {data && data.sales.length > 0 && (
        <div className="card table-card">
          <div className="thead sales-grid" aria-hidden>
            <span>{t("Sale")}</span>
            <span>{t("Takes off")}</span>
            <span>{t("When")}</span>
            <span>{t("Status")}</span>
            <span>{t("On")}</span>
            <span />
          </div>
          {data.sales.map((sale) => (
            <Row key={sale.id} sale={sale} onEdit={() => setEditing(sale)} onChanged={again} />
          ))}
        </div>
      )}
      <p className="soft">
        {t("Prices follow your products: a new price, or a product put in the category, counts at once. Where two sales cover a product the lower price wins. A discount code comes off the sale price. Orders already placed keep their prices.")}
      </p>
    </>
  )
}

function Row({ sale, onEdit, onChanged }: { sale: Sale; onEdit: () => void; onChanged: () => void }) {
  const action = useAction()
  const [status, tone] = STATUS[sale.status] ?? ["Off", "plain"]
  const label = t(status)
  const span = [sale.starts_at ? t("from {when}", { when: when(sale.starts_at) }) : "", sale.ends_at ? t("until {when}", { when: when(sale.ends_at) }) : t("no end")].filter(Boolean).join(" · ")
  const toggle = () =>
    action.run(async () => {
      await post<Schemas["AutomaticSaleOne"]>(`/admin/sales/${sale.id}`, { active: !sale.active } satisfies Schemas["SaleChange"])
      toast(sale.active ? t("{name} is off: prices are back to normal.", { name: sale.name }) : t("{name} is on again.", { name: sale.name }))
      onChanged()
    })
  const drop = () =>
    action.run(async () => {
      await remove(`/admin/sales/${sale.id}`)
      toast(t("{name} deleted. Prices are back to normal; placed orders keep theirs.", { name: sale.name }))
      onChanged()
    })
  return (
    <div className="trow sales-grid" data-sale={sale.name}>
      <span className="min-w-0">
        <strong className="block truncate">{sale.name}</strong>
        <span className="block truncate text-[13px] text-(--tx3)">
          {t.count(sale.product_count, "{where} · {n} product", "{where} · {n} products", { where: where(sale) })}
        </span>
        <span className="only-narrow block text-[13px] text-(--tx3)">
          {takesOff(sale)} · {span} · {label}
        </span>
        {action.error && <span className="block text-[13px] text-(--bad)">{known(action.error)}</span>}
      </span>
      <span className="only-wide">{takesOff(sale)}</span>
      <span className="only-wide text-[13px] text-(--tx2)">{span}</span>
      <span className="only-wide">
        <Badge tone={tone}>{label}</Badge>
      </span>
      <span className="ui-reset">
        <button
          type="button"
          role="switch"
          aria-checked={sale.active}
          aria-label={t("{name} on", { name: sale.name })}
          disabled={action.busy}
          onClick={toggle}
          className={cn("relative block h-[24px] w-[42px] rounded-full bg-(--bd2) transition-colors", sale.active && "bg-(--good)")}
        >
          <span className={cn("absolute top-[3px] left-[3px] h-[18px] w-[18px] rounded-full bg-white shadow transition-all", sale.active && "left-[21px]")} />
        </button>
      </span>
      <span className="flex justify-end gap-1">
        <button type="button" className="quiet px-2.5!" aria-label={t("Change {name}", { name: sale.name })} onClick={onEdit}>
          <Pencil size={15} aria-hidden />
        </button>
        <Sure label={<Trash2 size={15} aria-hidden />} name={t("Delete {name}", { name: sale.name })} ask={t("Delete?")} disabled={action.busy} onYes={drop} />
      </span>
    </div>
  )
}

function SaleForm({ sale, onDone, onCancel }: { sale: Sale | null; onDone: () => void; onCancel: () => void }) {
  const [name, setName] = useState(sale?.name ?? "")
  const [kind, setKind] = useState<Kind>(sale?.kind === "fixed" ? "fixed" : "percent")
  const [typed, setTyped] = useState(sale ? (sale.kind === "fixed" ? paisaToTaka(sale.amount_paisa ?? 0) : String(sale.percent ?? "")) : "")
  const [scope, setScope] = useState<Scope>((sale?.scope as Scope | undefined) ?? "all")
  const [category, setCategory] = useState(sale?.categories[0]?.id ?? "")
  const [products, setProducts] = useState<Named[]>(sale?.products ?? [])
  const [starts, setStarts] = useState(forBox(sale?.starts_at))
  const [ends, setEnds] = useState(forBox(sale?.ends_at))
  // the same key until it is saved: pressing again after a lost connection does not make it twice
  const [key] = useState(newKey)
  const categories = useLoad(() => get<Schemas["CategoryList"]>("/admin/categories"), [])
  const action = useAction(["name", "percent", "amount_paisa", "starts_at", "ends_at", ...(scope === "category" ? ["category_ids"] : [])])
  const off = kind === "percent" ? "percent" : "amount_paisa"
  const amount = value(kind, typed)
  const problem = !name.trim()
    ? t("Give the sale a name")
    : typeof amount === "string"
      ? amount
      : scope === "category" && !category
        ? t("Choose the category")
        : scope === "products" && products.length === 0
          ? t("Choose at least one product")
          : starts && ends && new Date(ends) <= new Date(starts)
            ? t("The end must be after the start")
            : ""
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onCancel()
    window.addEventListener("keydown", esc)
    return () => window.removeEventListener("keydown", esc)
  }, [onCancel])

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (problem || typeof amount === "string") return
    const fields = {
      name: name.trim(),
      kind,
      ...amount,
      scope,
      category_ids: scope === "category" ? [category] : [],
      product_ids: scope === "products" ? products.map((p) => p.id) : [],
      starts_at: fromBox(starts),
      ends_at: fromBox(ends),
    }
    action.run(async () => {
      const done = sale
        ? (await post<Schemas["AutomaticSaleOne"]>(`/admin/sales/${sale.id}`, fields satisfies Schemas["SaleChange"])).sale
        : (await post<Schemas["AutomaticSaleAdded"]>("/admin/sales", { ...fields, key } satisfies Schemas["NewSale"])).sale
      toast(t.count(done.product_count, "{name} saved: {n} product, {off}.", "{name} saved: {n} products, {off}.", { name: done.name, off: takesOff(done) }))
      onDone()
    })
  }

  return (
    <form className="card" onSubmit={save}>
      <h2 className="m-0! mb-3!">{sale ? t("Change {name}", { name: sale.name }) : t("New sale")}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="field mb-0! min-w-[200px] flex-1">
          <span>{t("Name")}</span>
          <input value={name} maxLength={80} placeholder={t("Winter sale")} onChange={(e) => setName(e.target.value)} {...action.box("name")} />
          <FieldError of={action} name="name" />
        </label>
        <label className="field mb-0! w-[130px]">
          <span>{t("Takes off")}</span>
          <input inputMode="numeric" value={typed} placeholder={kind === "percent" ? "10" : "100"} onChange={(e) => setTyped(e.target.value)} {...action.box(off)} />
          <FieldError of={action} name={off} />
        </label>
        <Choice
          name="sale-kind"
          label={t("Percent or taka")}
          value={kind}
          onChange={setKind}
          options={[
            ["percent", t("% off")],
            ["fixed", t("৳ off")],
          ]}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Choice
          name="sale-scope"
          label={t("Which products")}
          value={scope}
          onChange={setScope}
          options={[
            ["all", t("Whole shop")],
            ["category", t("One category")],
            ["products", t("Chosen products")],
          ]}
        />
        {scope === "category" && (
          <label className="field mb-0! min-w-[200px]">
            <span>{t("Category")}</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)} {...action.box("category_ids")}>
              <option value="">{t("Choose…")}</option>
              {categories.data?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <FieldError of={action} name="category_ids" />
          </label>
        )}
      </div>
      {scope === "products" && <ProductPicker chosen={products} onChosen={setProducts} />}
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="field mb-0!">
          <span>{t("Starts (empty: now)")}</span>
          <input type="datetime-local" value={starts} onChange={(e) => setStarts(e.target.value)} {...action.box("starts_at")} />
          <FieldError of={action} name="starts_at" />
        </label>
        <label className="field mb-0!">
          <span>{t("Ends (empty: never)")}</span>
          <input type="datetime-local" value={ends} onChange={(e) => setEnds(e.target.value)} {...action.box("ends_at")} />
          <FieldError of={action} name="ends_at" />
        </label>
        <button type="submit" disabled={!!problem || action.busy}>
          {sale ? t("Save changes") : t("Start sale")}
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          {t("Cancel")}
        </button>
      </div>
      {(name || typed) && problem && <p className="m-0 mt-2 text-[13px] text-(--bad)">{problem}</p>}
      <Problem text={action.error} />
    </form>
  )
}

function Choice<T extends string>({ name, label, value, onChange, options }: { name: string; label: string; value: T; onChange: (value: T) => void; options: [T, string][] }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {options.map(([key, text]) => (
        <label key={key} className={cn("pay-choice items-center! py-2!", value === key && "chosen")}>
          <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)} />
          <span className="font-medium">{text}</span>
        </label>
      ))}
    </div>
  )
}

function ProductPicker({ chosen, onChosen }: { chosen: Named[]; onChosen: (next: Named[]) => void }) {
  const [typed, setTyped] = useState("")
  const [found, setFound] = useState<Named[]>([])
  useEffect(() => {
    const words = typed.trim()
    if (words.length < 2) return setFound([])
    const timer = setTimeout(async () => {
      try {
        const data = await get<Schemas["ProductList"]>(`/admin/products?limit=8&q=${encodeURIComponent(words)}`)
        setFound(data.products.map((p) => ({ id: p.id, name: p.title })))
      } catch {
        setFound([])
      }
    }, 200)
    return () => clearTimeout(timer)
  }, [typed])
  const add = (one: Named) => {
    if (!chosen.some((c) => c.id === one.id)) onChosen([...chosen, one])
    setTyped("")
  }
  return (
    <div className="mt-3">
      <div className="relative">
        <input
          type="search"
          aria-label={t("Find a product to put in the sale")}
          placeholder={t("Find a product to put in the sale")}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && found[0]) {
              e.preventDefault()
              add(found[0])
            }
          }}
        />
        {found.length > 0 && (
          <ul className="buy-found" role="listbox" aria-label={t("Products found")}>
            {found.map((one) => (
              <li key={one.id}>
                <button type="button" className="ui-reset" onClick={() => add(one)}>
                  {one.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {chosen.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {chosen.map((one) => (
            <span key={one.id} className="inline-flex items-center gap-1 rounded-full bg-(--hv) py-1 pr-1 pl-3 text-[13px]">
              {one.name}
              <button type="button" className="quiet h-6! min-h-0! px-1.5!" aria-label={t("Take {name} out", { name: one.name })} onClick={() => onChosen(chosen.filter((c) => c.id !== one.id))}>
                <X size={13} aria-hidden />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}
