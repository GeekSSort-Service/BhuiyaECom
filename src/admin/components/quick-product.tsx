// Pieces shared by the product form and the quick "add it as a new product" drawer: the live profit line under the
// price and cost, the category list with "+ New category", and the drawer itself.
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from "react"
import { Plus, X } from "lucide-react"
import { get, post, type Schemas } from "../api"
import { barcodeProblem, nextBox } from "../logic/entry"
import { Photos, type Picture } from "./photos"
import { takaShown, takaToPaisa } from "../logic/money"
import { Field, FieldError, Problem, useAction, useLoad } from "../ui"
import { num, words } from "../lang"
import { categoriesFound } from "../logic/categoryFind"
import { Drawer, toast } from "./ui/kit"

const t = words("products")

/** "You earn ৳X a piece (Y%)" once both the price and the cost are typed; Y is of the price, as in the product list. */
export function ProfitHint({ price, cost }: { price: string; cost: string }) {
  const sells = takaToPaisa(price)
  const costs = takaToPaisa(cost)
  if (sells === null || costs === null || !price.trim() || !cost.trim()) return null
  const earn = sells - costs
  if (earn < 0) return <p className="profit-hint bad">{t("It costs {amount} more than it sells for", { amount: takaShown(-earn) })}</p>
  if (sells === 0) return null
  return <p className="profit-hint">{t("You earn {amount} a piece ({pct}%)", { amount: takaShown(earn), pct: num(Math.round((earn * 100) / sells)) })}</p>
}

/** The shop's categories as ticks, and "+ New category": type a name, Enter, and it is made and ticked. */
export function CategoryPicker({ chosen, onChange, compact }: { chosen: string[]; onChange: (chosen: string[]) => void; /** The chosen ones as small tags, the rest in a short box you can search. */ compact?: boolean }) {
  const list = useLoad(() => get<Schemas["CategoryList"]>("/admin/categories"), [])
  const [typing, setTyping] = useState<string | null>(null)
  const [finding, setFinding] = useState("")
  const action = useAction(["name"])
  const make = () => {
    const name = (typing ?? "").trim()
    if (!name) return setTyping(null)
    void action.run(async () => {
      const made = await post<Schemas["CategoryOne"]>("/admin/categories", { name } satisfies Schemas["NewCategory"])
      onChange([...chosen, made.category.id])
      setTyping(null)
      list.again()
    })
  }
  // Enter here makes the category; it must not save the product around it
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault()
      make()
    } else if (event.key === "Escape") {
      event.preventDefault()
      setTyping(null)
    }
  }
  const all = list.data?.categories ?? []
  const shown = compact ? categoriesFound(all, finding, chosen) : all
  const untick = (id: string) => onChange(chosen.filter((c) => c !== id))
  return (
    <fieldset>
      <legend>{t("Categories")}</legend>
      {compact && (
        <div className="category-tags">
          {chosen.length === 0 && <span className="soft">{t("None chosen yet")}</span>}
          {chosen.map((id) => (
            <button key={id} type="button" className="category-tag" onClick={() => untick(id)} aria-label={t("Take off {name}", { name: all.find((c) => c.id === id)?.name ?? "" })}>
              {all.find((c) => c.id === id)?.name ?? "…"} <X size={13} aria-hidden />
            </button>
          ))}
        </div>
      )}
      {compact && all.length > 6 && <input type="search" aria-label={t("Find a category")} placeholder={t("Find a category")} value={finding} onChange={(e) => setFinding(e.target.value)} onKeyDown={(e) => e.key === "Enter" && e.preventDefault()} />}
      <div className={compact ? "category-ticks category-scroll" : "category-ticks"}>
        {shown.map((category) => (
          <label key={category.id} className="check">
            <input type="checkbox" checked={chosen.includes(category.id)} onChange={(e) => onChange(e.target.checked ? [...chosen, category.id] : chosen.filter((c) => c !== category.id))} />
            {category.parent_id ? "— " : ""}
            {category.name}
          </label>
        ))}
      </div>
      {typing === null ? (
        <button type="button" className="quiet" onClick={() => setTyping("")}>
          <Plus size={16} aria-hidden /> {t("New category")}
        </button>
      ) : (
        <div className="row">
          <input autoFocus maxLength={100} aria-label={t("New category name")} placeholder={t("New category name, then Enter")} value={typing} onChange={(e) => setTyping(e.target.value)} onKeyDown={keys} {...action.box("name")} />
          <button type="button" className="quiet" disabled={action.busy} onClick={make}>
            {t("Add")}
          </button>
        </div>
      )}
      <FieldError of={action} name="name" />
      <Problem text={action.error || list.error} />
    </fieldset>
  )
}

const FIRST = "variants[0]."

/** The product that already has this barcode, asked for as it is typed, so the person hears it before saving. */
export function useBarcodeOwner(typed: string) {
  const [owner, setOwner] = useState<{ code: string; name: string } | null>(null)
  const code = typed.trim()
  useEffect(() => {
    if (code.length < 4) return
    let stale = false
    const wait = setTimeout(() => {
      get<Schemas["CounterItems"]>(`/admin/counter/items?q=${encodeURIComponent(code)}`)
        .then((found) => {
          const one = found.exact ? found.items.find((item) => item.barcode === code) : undefined
          if (!stale) setOwner(one ? { code, name: one.title } : null)
        })
        .catch(() => {})
    }, 250)
    return () => {
      stale = true
      clearTimeout(wait)
    }
  }, [code])
  return owner && owner.code === code ? owner.name : null
}

/** Enter goes to the next box, and from the last box saves: a scanner's Enter after a barcode only moves on. */
function enterMoves(event: KeyboardEvent<HTMLFormElement>) {
  const box = event.target as HTMLInputElement
  if (event.key !== "Enter" || event.shiftKey || event.defaultPrevented || box.tagName !== "INPUT" || ["checkbox", "file"].includes(box.type)) return
  event.preventDefault()
  const boxes = [...event.currentTarget.querySelectorAll<HTMLInputElement>("input:not([type=checkbox]):not([type=file])")].filter((b) => b.offsetParent !== null)
  const next = nextBox(boxes, box)
  if (next) {
    next.focus()
    next.select()
  } else event.currentTarget.requestSubmit()
}

const NOTHING = { title: "", barcode: "", price: "", cost: "", stock: "", was: "", expiry: "" }

/**
 * "Add a product" on one panel, for the till, Inventory and Purchases: scan the pack, type the name and price, done.
 * Only the name and the price are needed. The product is on the website and at the till at once. "Save and add
 * another" keeps the panel and the categories, for a whole delivery of new products.
 */
export function QuickProduct({ barcode, fromPurchase, onAdded, onClose }: { barcode?: string; /** The purchase counts the pieces in, so stock is not asked here. */ fromPurchase?: boolean; /** `another`: the panel stays open for the next one. */ onAdded: (product: Schemas["Product"], another: boolean) => void; onClose: () => void }) {
  const [typed, setTyped] = useState({ ...NOTHING, barcode: barcode ?? "" })
  const [chosen, setChosen] = useState<string[]>([])
  const [pictures, setPictures] = useState<Picture[]>([])
  const code = useRef<HTMLInputElement>(null)
  const name = useRef<HTMLInputElement>(null)
  // Opening a panel puts the cursor on its ✕ (the browser does that), where a typed space would shut it. This runs after
  // the panel has opened: a scanned code is already there, so the name is next; otherwise the barcode.
  useEffect(() => {
    ;(barcode ? name : code).current?.focus()
  }, [barcode])
  const action = useAction(["title", "category_ids", "images", "expiry", ...["barcode", "price_paisa", "cost_paisa", "compare_at_paisa", "stock"].map((box) => FIRST + box)])
  const owner = useBarcodeOwner(typed.barcode)
  const short = barcodeProblem(typed.barcode)
  const set = (key: keyof typeof NOTHING) => (event: ChangeEvent<HTMLInputElement>) => setTyped((now) => ({ ...now, [key]: event.target.value }))
  const box = (name: string) => action.box(FIRST + name)
  const wrong = (name: string) => <FieldError of={action} name={FIRST + name} />

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const another = (event.nativeEvent as SubmitEvent).submitter?.dataset.another === "yes"
    if (owner || short || action.busy) return
    void action.run(async () => {
      const amount = (text: string, wrongWords: string) => {
        if (!text.trim()) return null
        const paisa = takaToPaisa(text)
        if (paisa === null) throw new Error(wrongWords)
        return paisa
      }
      const price = takaToPaisa(typed.price)
      if (price === null) throw new Error(t("Type the price in taka, for example 450 or 199.50"))
      const was = amount(typed.was, t("The old price is not an amount"))
      if (was !== null && was <= price) throw new Error(t("The old price must be more than the price, or left empty"))
      const pieces = fromPurchase ? "0" : typed.stock.trim()
      if (pieces && !/^\d{1,6}$/.test(pieces)) throw new Error(t("Stock is a whole number, or empty for not counted"))
      const made = await post<Schemas["ProductOne"]>("/admin/products", {
        title: typed.title,
        status: "published",
        category_ids: chosen,
        images: pictures.map((p) => p.path),
        expiry: typed.expiry || null,
        variants: [{ title: "Default", barcode: typed.barcode.trim() || null, price_paisa: price, compare_at_paisa: was, cost_paisa: amount(typed.cost, t("The cost is not an amount")), stock: pieces ? Number(pieces) : null }],
      } satisfies Schemas["NewProduct"])
      toast(t("Added: {name}", { name: made.product.title }))
      if (another) {
        setTyped(NOTHING)
        setPictures([])
        code.current?.focus()
      }
      onAdded(made.product, another)
    })
  }

  return (
    <Drawer title={t("New product")} sub={t("Only the name and the price are needed. Enter goes to the next box.")} onClose={onClose}>
      <form onSubmit={save} onKeyDown={enterMoves}>
        <Field label={t("Barcode (scan the pack, or skip)")}>
          <input ref={code} data-scan="product" autoComplete="off" maxLength={64} value={typed.barcode} onChange={set("barcode")} {...box("barcode")} />
          {wrong("barcode")}
        </Field>
        {owner && <p className="profit-hint bad" role="alert">{t("Already in the shop: {name}. Find it in Inventory instead.", { name: owner })}</p>}
        {short && <p className="soft">{t("A barcode has at least 4 characters")}</p>}
        <Field label={t("Name")}>
          <input ref={name} required maxLength={200} value={typed.title} onChange={set("title")} {...action.box("title")} />
          <FieldError of={action} name="title" />
        </Field>
        <div className="fields">
          <Field label={t("Price (৳)")}>
            <input inputMode="decimal" required value={typed.price} onChange={set("price")} {...box("price_paisa")} />
            {wrong("price_paisa")}
          </Field>
          <Field label={t("Cost to you")}>
            <input inputMode="decimal" value={typed.cost} onChange={set("cost")} {...box("cost_paisa")} />
            {wrong("cost_paisa")}
          </Field>
          {!fromPurchase && (
            <Field label={t("Stock (empty = not counted)")}>
              <input inputMode="numeric" value={typed.stock} onChange={set("stock")} {...box("stock")} />
              {wrong("stock")}
            </Field>
          )}
        </div>
        <ProfitHint price={typed.price} cost={typed.cost} />
        {fromPurchase && <p className="soft">{t("How many arrived is typed on the purchase.")}</p>}
        <div className="fields">
          <Field label={t("Old price, crossed out")}>
            <input inputMode="decimal" value={typed.was} onChange={set("was")} {...box("compare_at_paisa")} />
            {wrong("compare_at_paisa")}
          </Field>
          <Field label={t("Expiry month on the pack")}>
            <input type="month" value={typed.expiry} onChange={set("expiry")} {...action.box("expiry")} />
            <FieldError of={action} name="expiry" />
          </Field>
        </div>
        <Photos pictures={pictures} setPictures={setPictures} of={action} />
        <CategoryPicker chosen={chosen} onChange={setChosen} />
        <Problem text={action.error} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={action.busy || !!owner || short}>
            {action.busy ? t("Please wait…") : t("Add product")}
          </button>
          <button type="submit" className="quiet" data-another="yes" disabled={action.busy || !!owner || short}>
            {t("Save and add another")}
          </button>
        </div>
      </form>
    </Drawer>
  )
}
