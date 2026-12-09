// Purchases (spec/08 §2.4): what arrived from which supplier, what the shop still owes, paying it, and what to buy next.
// Saving a purchase adds the pieces to stock and averages the cost price on the server. A new purchase being typed is
// kept in this browser tab (sessionStorage) until it is saved or cancelled, so leaving to add a product loses nothing.

import { QuickProduct } from "../components/quick-product"
import { deliverTo } from "../logic/scanner"
import { burstCode } from "../logic/till"
import { ClipboardCopy, Ellipsis, PackagePlus, Plus, Printer, ShoppingCart, Trash2, Truck, Wallet, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Badge, Drawer, Key, Loading, Nothing, PageHead, StatTabs, toast, useKey } from "../components/ui/kit"
import { MonthPicker } from "../components/ui/month-picker"
import { dhakaDay } from "../logic/day"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { num, when, words as wordsFor } from "../lang"
import { LabelSheet, type LabelAsk } from "./Labels"

const t = wordsFor("purchases")

type Purchase = Schemas["Purchase"]
type Month = Schemas["PurchaseMonth"]

const dayShown = (day: string) => when(`${day}T00:00:00+06:00`, { day: "numeric", month: "short" })
const goods = (p: Purchase) => p.items.map((i) => `${num(i.quantity)} × ${i.title}`).join(", ")
const initial = (name: string) => (name.trim()[0] ?? "?").toUpperCase()
/** One label for each piece that arrived. */
const labelsFor = (p: Purchase): LabelAsk[] => p.items.map((i) => ({ variant: i.variant_id, count: i.quantity }))
const pieces = (p: Purchase) => p.items.reduce((n, i) => n + i.quantity, 0)

/* ── the new purchase being typed, kept in this tab ───────────────────── */

const DRAFT = "shop-admin-purchase-draft"
type Draft = { supplier: string; lines: Line[]; paidHow: "all" | "none" | "part"; paidTyped: string; day: string; invoice: string; tax: string; note: string; key: string }

function readDraft(): Draft | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(DRAFT) ?? "null") as Draft | null
    return kept && Array.isArray(kept.lines) && typeof kept.supplier === "string" ? kept : null
  } catch {
    return null
  }
}
function keepDraft(draft: Draft | null) {
  try {
    if (draft) sessionStorage.setItem(DRAFT, JSON.stringify(draft))
    else sessionStorage.removeItem(DRAFT)
  } catch {
    /* private window: the draft lives only while the drawer is open */
  }
}

export function Purchases() {
  const thisMonth = dhakaDay().slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  // an unfinished purchase from before (left to add a product): opened again
  const [adding, setAdding] = useState(() => readDraft() !== null)
  const [editing, setEditing] = useState<Purchase | null>(null)
  const [printing, setPrinting] = useState<LabelAsk[] | null>(null)
  const [arrived, setArrived] = useState<Purchase | null>(null)
  const [supplier, setSupplier] = useState("")
  const [owedOnly, setOwedOnly] = useState(false)
  const list = useLoad(() => get<Month>(`/admin/purchases?month=${month}`), [month])
  const reorder = useLoad(() => get<Schemas["Reorder"]>("/admin/purchases/reorder"), [])
  useKey("F2", () => setAdding(true))
  const again = () => (list.again(), reorder.again())

  const shown = (list.data?.purchases ?? []).filter((p) => (!supplier || p.supplier.toLowerCase() === supplier.toLowerCase()) && (!owedOnly || p.total_paisa > p.paid_paisa))

  return (
    <>
      <PageHead title={t("Purchases")} icon={ShoppingCart} sub={t("Stock bought from suppliers, what you still owe them, and what to buy next.")}>
        <button type="button" onClick={() => setAdding(true)}>
          <Plus size={16} aria-hidden /> {t("New purchase")} <Key>F2</Key>
        </button>
      </PageHead>

      {list.data && (
        <StatTabs
          label={t("Purchases at a glance")}
          value={null}
          items={[
            { key: "bought", fixed: true, label: t("Bought this month"), count: takaShown(list.data.total_paisa), hint: t.count(list.data.purchases.length, "{n} delivery", "{n} deliveries"), icon: Truck, tone: "plain" },
            { key: "owed", fixed: true, label: t("You owe suppliers"), count: takaShown(list.data.owed_paisa), hint: list.data.dues.length ? t.count(list.data.dues.length, "{n} supplier", "{n} suppliers") : t("nothing owed"), icon: Wallet, tone: list.data.owed_paisa > 0 ? "warn" : "good" },
            { key: "buy", fixed: true, label: t("What to buy"), count: reorder.data?.count ?? "…", hint: t("out or running low"), icon: PackagePlus, tone: reorder.data?.count ? "bad" : "good" },
          ]}
        />
      )}

      {arrived && (
        <p className="tip items-center!">
          <Printer size={16} className="flex-none text-(--acc)" aria-hidden />
          <span className="min-w-0 flex-1">{t("Saved. Labels for the {n} pieces that arrived?", { n: pieces(arrived) })}</span>
          <button type="button" onClick={() => (setPrinting(labelsFor(arrived)), setArrived(null))}>
            {t("Print labels")}
          </button>
          <button type="button" className="quiet px-2.5!" aria-label={t("Not now")} onClick={() => setArrived(null)}>
            <X size={15} aria-hidden />
          </button>
        </p>
      )}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className="min-w-0">
          <div className="row between">
            <h2 className="m-0!">{t("Bought in")}</h2>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label={t("Supplier")} className="w-auto!" value={supplier} onChange={(e) => setSupplier(e.target.value)}>
                <option value="">{t("Any supplier")}</option>
                {list.data?.suppliers.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
              <label className="check text-[14px]">
                <input type="checkbox" checked={owedOnly} onChange={(e) => setOwedOnly(e.target.checked)} /> {t("Still owed only")}
              </label>
              <div className="w-[250px]">
                <MonthPicker label={t("Bought in")} value={month} years={[Number(thisMonth.slice(0, 4)) - 5, Number(thisMonth.slice(0, 4))]} onChange={(chosen) => setMonth(chosen > thisMonth ? thisMonth : chosen)} />
              </div>
            </div>
          </div>
          <Problem text={list.error} />
          {!list.data && !list.error && <Loading rows={3} />}
          {list.data && shown.length === 0 && (
            <Nothing icon={Truck} title={list.data.purchases.length ? t("None match") : t("Nothing bought in this month")}>
              {list.data.purchases.length ? t("Change the supplier or the paid filter.") : t("When a delivery arrives, press New purchase.")}
            </Nothing>
          )}
          {shown.length > 0 && (
            <div className="card table-card">
              <div className="thead purchases-grid" aria-hidden>
                <span>{t("Supplier")}</span>
                <span>{t("Arrived")}</span>
                <span>{t("Goods")}</span>
                <span className="num">{t("Total")}</span>
                <span>{t("Paid")}</span>
                <span />
              </div>
              {shown.map((p) => {
                const owed = p.total_paisa - p.paid_paisa
                return (
                  <div key={p.id} className="trow purchases-grid" data-purchase={p.id}>
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-(--acc2) font-semibold text-(--acc)">{initial(p.supplier)}</span>
                      <span className="min-w-0">
                        <strong className="block truncate">{p.supplier}</strong>
                        <span className="block truncate text-[13px] text-(--tx3)">
                          <span className="only-narrow">{dayShown(p.bought_on)} · </span>
                          {p.invoice_no ? t("Invoice {number}", { number: p.invoice_no }) : <span className="only-narrow">{goods(p)}</span>}
                        </span>
                      </span>
                    </span>
                    <span className="only-wide text-(--tx2)">{dayShown(p.bought_on)}</span>
                    <span className="only-wide min-w-0">
                      <span className="block truncate text-(--tx2)" title={goods(p)}>
                        {goods(p)}
                      </span>
                      {p.note && <span className="block truncate text-[13px] text-(--tx3)">{p.note}</span>}
                    </span>
                    <strong className="num">{takaShown(p.total_paisa)}</strong>
                    <span className="only-wide">{owed > 0 ? <Badge tone="warn">{t("Owe {amount}", { amount: takaShown(owed) })}</Badge> : <Badge tone="good">{t("Paid")}</Badge>}</span>
                    <span className="flex justify-end">
                      <button type="button" className="quiet px-2.5!" aria-label={t("Open the purchase from {supplier}", { supplier: p.supplier })} onClick={() => setEditing(p)}>
                        <Ellipsis size={16} aria-hidden />
                      </button>
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        <aside className="grid min-w-0 gap-4">
          {list.data && <Owed dues={list.data.dues} onPaid={again} />}
          <ToBuy data={reorder.data} error={reorder.error} />
        </aside>
      </div>

      {adding && list.data && (
        <NewPurchase
          suppliers={list.data.suppliers}
          onClose={() => setAdding(false)}
          onSaved={(saved) => {
            setAdding(false)
            setMonth(saved.bought_on.slice(0, 7))
            setArrived(saved)
            again()
          }}
        />
      )}
      {editing && (
        <EditPapers
          key={editing.id}
          purchase={editing}
          onClose={() => setEditing(null)}
          onSaved={again}
          onLabels={() => {
            // the drawer closes first: the labels open over the screen
            setEditing(null)
            setPrinting(labelsFor(editing))
          }}
        />
      )}
      {printing && <LabelSheet asked={printing} onClose={() => setPrinting(null)} onMade={again} />}
    </>
  )
}

function DeletePurchase({ purchase, onDone }: { purchase: Purchase; onDone: () => void }) {
  const ask = t("Tap again: delete {amount}", { amount: takaShown(purchase.total_paisa) })
  const action = useAction()
  const yes = () =>
    action.run(async () => {
      const done = await remove<Schemas["PurchaseRemoved"]>(`/admin/purchases/${purchase.id}`).catch((problem: Error) => {
        toast(problem.message, true)
        throw problem
      })
      const said = [
        t("Purchase deleted: {n} pieces taken off the shelf.", { n: done.pieces_taken }),
        done.pieces_held ? t("{n} stay: orders hold them.", { n: done.pieces_held }) : "",
        done.not_counted.length ? t("Not counted, so nothing taken: {items}.", { items: done.not_counted.join(", ") }) : "",
        t("Check the cost prices in Inventory."),
      ]
      toast(said.filter(Boolean).join(" "))
      onDone()
    })
  return (
    <>
      <Sure
        name={t("Delete the purchase from {supplier}", { supplier: purchase.supplier })}
        label={
          <>
            <Trash2 size={15} aria-hidden /> {t("Delete this purchase")}
          </>
        }
        ask={ask}
        disabled={action.busy}
        onYes={yes}
      />
    </>
  )
}

function Owed({ dues, onPaid }: { dues: Schemas["SupplierDue"][]; onPaid: () => void }) {
  const [paying, setPaying] = useState("")
  return (
    <section className="card">
      <h2 className="m-0!">{t("You owe suppliers")}</h2>
      <p className="soft mt-0.5! mb-3!">{t("Paying takes it off the oldest purchases first.")}</p>
      {dues.length === 0 && <p className="m-0 font-medium text-(--good)">{t("Nothing is owed.")}</p>}
      {dues.map((due) => (
        <div key={due.supplier} className="border-t border-(--bd) py-2.5 first:border-t-0">
          <div className="flex items-center gap-3">
            <span className="grid h-8 w-8 flex-none place-items-center rounded-full bg-(--acc2) text-[13px] font-semibold text-(--acc)">{initial(due.supplier)}</span>
            <strong className="min-w-0 flex-1 truncate">{due.supplier}</strong>
            <strong className="tabular-nums">{takaShown(due.due_paisa)}</strong>
            {paying !== due.supplier && (
              <button type="button" className="quiet" onClick={() => setPaying(due.supplier)}>
                {t("Pay")}
              </button>
            )}
          </div>
          {paying === due.supplier && <Pay due={due} onClose={() => setPaying("")} onPaid={onPaid} />}
        </div>
      ))}
    </section>
  )
}

function Pay({ due, onClose, onPaid }: { due: Schemas["SupplierDue"]; onClose: () => void; onPaid: () => void }) {
  const [typed, setTyped] = useState("")
  const [key] = useState(newKey)
  const action = useAction(["amount_paisa"])
  const amount = takaToPaisa(typed)
  const wrong = typed !== "" && (amount === null || amount <= 0 || amount % 100 !== 0 || amount > due.due_paisa)
  const pay = (paisa: number) =>
    action.run(async () => {
      const done = await post<Schemas["SupplierPaid"]>("/admin/purchases/pay-supplier", { supplier: due.supplier, amount_paisa: paisa, key })
      toast(`${t("{amount} paid to {supplier}.", { amount: takaShown(paisa), supplier: done.supplier })} ${done.still_owed_paisa ? t("You still owe {amount}.", { amount: takaShown(done.still_owed_paisa) }) : t("Nothing more is owed.")}`)
      onClose()
      onPaid()
    })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (amount && !wrong) pay(amount)
  }
  return (
    <form className="mt-2.5 grid gap-2" onSubmit={submit}>
      <div className="flex gap-2">
        <input autoFocus inputMode="decimal" aria-label={t("Amount to pay {supplier}, in taka", { supplier: due.supplier })} placeholder={t("Amount (৳)")} value={typed} onChange={(e) => setTyped(e.target.value)} aria-invalid={wrong || !!action.fields.amount_paisa} aria-describedby={action.box("amount_paisa")["aria-describedby"]} />
        <button type="submit" disabled={!amount || wrong || action.busy}>
          {t("Pay")}
        </button>
      </div>
      {wrong && <p className="m-0 text-[13px] text-(--bad)">{t("Whole taka, up to {amount}.", { amount: takaShown(due.due_paisa) })}</p>}
      <FieldError of={action} name="amount_paisa" />
      <div className="flex gap-2">
        <button type="button" className="quiet" disabled={action.busy} onClick={() => pay(due.due_paisa)}>
          {t("Pay all {amount}", { amount: takaShown(due.due_paisa) })}
        </button>
        <button type="button" className="quiet" onClick={onClose}>
          {t("Cancel")}
        </button>
      </div>
      <Problem text={action.error} />
    </form>
  )
}

function ToBuy({ data, error }: { data: Schemas["Reorder"] | null; error: string }) {
  const copy = async (group: Schemas["ReorderGroup"]) => {
    const text = [group.supplier || "Supplier", ...group.items.map((i) => `${i.suggest} × ${i.title}`)].join("\n")
    try {
      await navigator.clipboard.writeText(text)
      toast(t("List copied: paste it into a message to the supplier"))
    } catch {
      toast(t("Could not copy: select the list and copy it by hand"), true)
    }
  }
  return (
    <section className="card">
      <h2 className="m-0!">{t("What to buy")}</h2>
      <p className="soft mt-0.5! mb-3!">{t("Counted products on the website with 5 or fewer left, by who sold them to you last.")}</p>
      <Problem text={error} />
      {!data && !error && <Loading rows={2} />}
      {data?.count === 0 && <p className="m-0 font-medium text-(--good)">{t("Nothing is running low.")}</p>}
      {data?.groups.map((group) => (
        <div key={group.supplier} className="mt-3 first:mt-0">
          <div className="mb-1 flex items-center gap-2">
            <strong className="min-w-0 flex-1 truncate">{group.supplier || t("Never bought here")}</strong>
            <button type="button" className="quiet tap px-2.5! py-1!" onClick={() => copy(group)}>
              <ClipboardCopy size={14} aria-hidden /> {t("Copy list")}
            </button>
          </div>
          {group.items.map((item) => (
            <div key={item.variant_id} className="flex items-baseline gap-2 border-t border-(--bd) py-2 text-[14px]">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{item.title}</span>
                <span className="block text-[12.5px] text-(--tx3)">
                  {item.available ? t("{n} left", { n: item.available }) : t("none left")} · {t("{n} sold in 30 days", { n: item.sold_30 })}
                  {item.last_cost_paisa != null && ` · ${t("last {amount}", { amount: takaShown(item.last_cost_paisa) })}`}
                </span>
              </span>
              <Badge tone={item.available ? "warn" : "bad"}>{t("buy {n}", { n: item.suggest })}</Badge>
            </div>
          ))}
        </div>
      ))}
    </section>
  )
}

/* ── a new purchase ─────────────────────────────────────────────────── */

type Line = { variant: string; title: string; left: number | null; priceNow: number; quantity: string; cost: string; price: string; expiry: string }
type Found = { variant: string; title: string; barcode: string; sku: string; left: number | null; price: number; cost: number | null }

/** What a scanned or typed code matches exactly: a barcode first, else a SKU. */
export function exactly(found: Found[], code: string): Found[] {
  const typed = code.trim().toLowerCase()
  if (!typed) return []
  const byBarcode = found.filter((f) => f.barcode.toLowerCase() === typed)
  return byBarcode.length ? byBarcode : found.filter((f) => f.sku.toLowerCase() === typed)
}

function NewPurchase({ suppliers, onClose, onSaved }: { suppliers: string[]; onClose: () => void; onSaved: (purchase: Purchase) => void }) {
  const [kept] = useState(readDraft)
  const [supplier, setSupplier] = useState(kept?.supplier ?? "")
  const [lines, setLines] = useState<Line[]>(kept?.lines ?? [])
  const [paidHow, setPaidHow] = useState<"all" | "none" | "part">(kept?.paidHow ?? "all")
  const [paidTyped, setPaidTyped] = useState(kept?.paidTyped ?? "")
  const [day, setDay] = useState(kept?.day ?? dhakaDay())
  const [invoice, setInvoice] = useState(kept?.invoice ?? "")
  const [tax, setTax] = useState(kept?.tax ?? "")
  const [note, setNote] = useState(kept?.note ?? "")
  const [more, setMore] = useState(!!(kept && (kept.invoice || kept.tax || kept.note || kept.day !== dhakaDay())))
  const [key, setKey] = useState(kept?.key ?? newKey())
  // everything typed is kept in this tab until it is saved or cancelled
  useEffect(() => {
    if (supplier || lines.length) keepDraft({ supplier, lines, paidHow, paidTyped, day, invoice, tax, note, key })
  }, [supplier, lines, paidHow, paidTyped, day, invoice, tax, note, key])
  const cancel = () => {
    keepDraft(null)
    onClose()
  }
  const action = useAction([
    "supplier",
    "items",
    /^items\[\d+\]\.(quantity|cost_paisa|price_paisa|expiry)$/,
    ...(paidHow === "part" ? ["paid_paisa"] : []),
    ...(more ? ["bought_on", "invoice_no", "tax_paisa", "note"] : []),
  ])
  const search = useRef<HTMLInputElement>(null)
  const form = useRef<HTMLFormElement>(null)
  useScanToSearch(form, search)
  // a product the shop does not have yet: added in a panel over the purchase, then put on it
  const [quick, setQuick] = useState<string | null>(null)

  const parsed = lines.map((l) => ({ quantity: Number(l.quantity), cost: takaToPaisa(l.cost), price: l.price === "" ? null : takaToPaisa(l.price) }))
  const linesOk = parsed.every((p) => Number.isInteger(p.quantity) && p.quantity >= 1 && p.quantity <= 100000 && p.cost !== null && (p.price === null || (p.price > 0 && p.price % 100 === 0)))
  // the server rounds to whole taka the same way
  const exact = parsed.reduce((sum, p) => sum + (linesOk ? p.quantity * (p.cost ?? 0) : 0), 0)
  const total = Math.floor((exact + 50) / 100) * 100
  const paid = paidHow === "all" ? total : paidHow === "none" ? 0 : takaToPaisa(paidTyped)
  const paidOk = paid !== null && paid >= 0 && paid % 100 === 0 && paid <= total
  const pieces = parsed.reduce((n, p) => n + (Number.isInteger(p.quantity) ? p.quantity : 0), 0)
  const missing = !supplier.trim() ? t("Say who you bought from") : lines.length === 0 ? t("Add what you bought") : !linesOk ? t("Fill in how many and the cost of every product (selling price in whole taka)") : !paidOk ? t("Check the amount you paid") : ""

  const add = (found: Found) => {
    const already = lines.some((l) => l.variant === found.variant)
    if (already) toast(t("{name} is already on the list: change its quantity.", { name: found.title }))
    else setLines((now) => [...now, { variant: found.variant, title: found.title, left: found.left, priceNow: found.price, quantity: "", cost: found.cost != null ? paisaToTaka(found.cost) : "", price: paisaToTaka(found.price), expiry: "" }])
    // straight to its quantity, the new line's or the one already there
    setTimeout(() => {
      const box = document.querySelector<HTMLInputElement>(`[data-line="${found.variant}"] input`)
      box?.focus()
      box?.select()
      // a moment later than the page's redraw: a new-product panel has to be gone before the line can take the cursor
    }, 60)
  }
  // Enter in a line's box goes to the next box, then to the next line, then back to the search: it never saves
  const enterNext = (event: React.KeyboardEvent<HTMLTableRowElement>) => {
    if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    const boxes = [...(event.currentTarget.closest("tbody")?.querySelectorAll<HTMLInputElement>("input") ?? [])]
    const next = boxes[boxes.indexOf(event.target) + 1]
    if (next) {
      next.focus()
      next.select?.()
    } else search.current?.focus()
  }
  const change = (variant: string, part: Partial<Line>) => setLines((now) => now.map((l) => (l.variant === variant ? { ...l, ...part } : l)))

  const save = () => {
    if (missing) return
    action.run(async () => {
      const done = await post<Schemas["PurchaseAdded"]>("/admin/purchases", {
        supplier: supplier.trim(),
        bought_on: day,
        invoice_no: invoice.trim() || null,
        note: note.trim() || null,
        tax_paisa: tax.trim() ? takaToPaisa(tax) : null,
        paid_paisa: paid,
        key,
        items: lines.map((l, i) => ({
          variant_id: l.variant,
          quantity: parsed[i]!.quantity,
          cost_paisa: parsed[i]!.cost,
          // only when it changes
          price_paisa: parsed[i]!.price !== null && parsed[i]!.price !== l.priceNow ? parsed[i]!.price : null,
          expiry: l.expiry || null,
        })),
      })
      const owe = done.purchase.total_paisa - done.purchase.paid_paisa
      toast(owe > 0 ? t("Purchase saved: {n} pieces added to stock. You owe {supplier} {amount}.", { n: pieces, supplier: done.purchase.supplier, amount: takaShown(owe) }) : t("Purchase saved: {n} pieces added to stock.", { n: pieces }))
      setKey(newKey())
      keepDraft(null)
      onSaved(done.purchase)
    })
  }
  useKey("F2", save)

  // the panel sits beside the purchase, not inside its form: one form inside another does not submit
  return (
    <>
    {quick !== null && (
      <QuickProduct
        fromPurchase
        barcode={quick}
        onClose={() => setQuick(null)}
        onAdded={(product, another) => {
          if (!another) setQuick(null)
          const v = product.variants[0]
          if (v) add({ variant: v.id, title: product.title, barcode: v.barcode ?? "", sku: v.sku ?? "", left: v.counted ? v.on_hand - v.reserved : null, price: v.price_paisa, cost: v.cost_paisa ?? null })
        }}
      />
    )}
    <Drawer wide title={t("New purchase")} sub={kept ? t("Your unfinished purchase is back, as you left it.") : t("What arrived from a supplier. It is added to your stock when you save.")} onClose={onClose}>
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <h3 className="step-title">{t("1. Who did you buy from?")}</h3>
        {suppliers.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {suppliers.slice(0, 12).map((name) => (
              <button key={name} type="button" className={cn("quiet chip", supplier === name && "chosen")} aria-pressed={supplier === name} onClick={() => (setSupplier(name), search.current?.focus())}>
                {name}
              </button>
            ))}
          </div>
        )}
        <input aria-label={t("Supplier's name")} placeholder={suppliers.length ? t("Or type a new supplier's name") : t("The supplier's name")} maxLength={120} value={supplier} onChange={(e) => setSupplier(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), search.current?.focus())} {...action.box("supplier")} />
        <FieldError of={action} name="supplier" />

        <h3 className="step-title">{t("2. What did you buy?")}</h3>
        <ProductSearch box={search} onPick={add} onNew={setQuick} />
        <FieldError of={action} name="items" />
        {lines.length > 0 && (
          <div className="mt-2 overflow-x-auto">
            <table className="buy-lines">
              <thead>
                <tr>
                  <th>{t("Product")}</th>
                  <th>{t("How many")}</th>
                  <th>{t("Cost each (৳)")}</th>
                  <th>{t("Sell at (৳)")}</th>
                  <th>{t("Expiry on pack")}</th>
                  <th className="num">{t("Line")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lines.map((line, i) => {
                  const p = parsed[i]!
                  const sell = p.price ?? line.priceNow
                  const profit = p.cost !== null ? sell - p.cost : null
                  return (
                    <tr key={line.variant} data-line={line.variant} onKeyDown={enterNext}>
                      <td>
                        <strong className="block">{line.title}</strong>
                        <span className="block text-[12.5px] text-(--tx3)">
                          {line.left === null ? t("Not counted yet") : t("{n} in stock now", { n: line.left })}
                          {profit !== null && (profit >= 0 ? ` · ${t("{amount} profit each", { amount: takaShown(profit) })}` : <span className="text-(--bad)"> · {t("costs {amount} more than it sells for", { amount: takaShown(-profit) })}</span>)}
                        </span>
                      </td>
                      <td>
                        <input inputMode="numeric" aria-label={t("How many {name}", { name: line.title })} value={line.quantity} onChange={(e) => change(line.variant, { quantity: e.target.value.replace(/\D/g, "") })} {...action.box(`items[${i}].quantity`)} />
                        <FieldError of={action} name={`items[${i}].quantity`} />
                      </td>
                      <td>
                        <input inputMode="decimal" aria-label={t("Cost of one {name}, in taka", { name: line.title })} value={line.cost} onChange={(e) => change(line.variant, { cost: e.target.value })} {...action.box(`items[${i}].cost_paisa`)} />
                        <FieldError of={action} name={`items[${i}].cost_paisa`} />
                      </td>
                      <td>
                        <input inputMode="numeric" aria-label={t("Selling price of {name}, in taka", { name: line.title })} value={line.price} onChange={(e) => change(line.variant, { price: e.target.value })} {...action.box(`items[${i}].price_paisa`)} />
                        <FieldError of={action} name={`items[${i}].price_paisa`} />
                      </td>
                      <td>
                        <input type="month" aria-label={t("Month printed on the pack of {name}", { name: line.title })} value={line.expiry} onChange={(e) => change(line.variant, { expiry: e.target.value })} {...action.box(`items[${i}].expiry`)} />
                        <FieldError of={action} name={`items[${i}].expiry`} />
                      </td>
                      <td className="num">{p.cost !== null && p.quantity ? takaShown(p.quantity * p.cost) : "—"}</td>
                      <td>
                        <button type="button" className="quiet px-2.5!" aria-label={t("Take {name} off", { name: line.title })} onClick={() => setLines((now) => now.filter((l) => l.variant !== line.variant))}>
                          <X size={15} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            <p className="m-0 mt-2 text-right font-semibold">{t("Total {amount}", { amount: takaShown(total) })}</p>
          </div>
        )}

        <h3 className="step-title">{t("3. How much have you paid?")}</h3>
        <div role="radiogroup" aria-label={t("Paid")} className="grid gap-2 sm:grid-cols-3">
          {(
            [
              ["all", t("All of it"), t("{amount} paid, nothing owed", { amount: takaShown(total) })],
              ["none", t("Nothing yet"), t("You will owe {amount}", { amount: takaShown(total) })],
              ["part", t("Part of it"), paidHow === "part" && paidOk ? t("You will owe {amount}", { amount: takaShown(total - (paid ?? 0)) }) : t("Type the amount")],
            ] as const
          ).map(([value, label, about]) => (
            <label key={value} className={cn("pay-choice", paidHow === value && "chosen")}>
              <input type="radio" name="paid" checked={paidHow === value} onChange={() => setPaidHow(value)} />
              <span>
                <strong className="block">{label}</strong>
                <span className="block text-[12.5px] text-(--tx3)">{about}</span>
              </span>
            </label>
          ))}
        </div>
        {paidHow === "part" && (
          <label className="field mt-2">
            <span>{t("Paid (৳, whole taka)")}</span>
            <input inputMode="numeric" value={paidTyped} onChange={(e) => setPaidTyped(e.target.value)} aria-invalid={(paidTyped !== "" && !paidOk) || !!action.fields.paid_paisa} aria-describedby={action.box("paid_paisa")["aria-describedby"]} />
            {paidTyped !== "" && !paidOk && <small className="text-(--bad)">{(paid ?? 0) > total ? t("That is more than the total.") : t("Whole taka, 0 or more.")}</small>}
            <FieldError of={action} name="paid_paisa" />
          </label>
        )}

        <p className="soft mt-4!">
          {day === dhakaDay() ? t("Dated today.") : t("Dated {day}.", { day: dayShown(day) })}{" "}
          {!more && (
            <button type="button" className="link" onClick={() => setMore(true)}>
              {t("Another day, an invoice number, the VAT on their invoice, or a note")}
            </button>
          )}
        </p>
        {more && (
          <div className="grid gap-x-4 sm:grid-cols-2">
            <label className="field">
              <span>{t("Day it arrived")}</span>
              <input type="date" max={dhakaDay()} value={day} onChange={(e) => setDay(e.target.value || dhakaDay())} {...action.box("bought_on")} />
              <FieldError of={action} name="bought_on" />
            </label>
            <label className="field">
              <span>{t("Their invoice number")}</span>
              <input maxLength={60} value={invoice} onChange={(e) => setInvoice(e.target.value)} {...action.box("invoice_no")} />
              <FieldError of={action} name="invoice_no" />
            </label>
            <label className="field">
              <span>{t("VAT on their invoice (৳)")}</span>
              <input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} {...action.box("tax_paisa")} />
              <FieldError of={action} name="tax_paisa" />
            </label>
            <label className="field">
              <span>{t("Note")}</span>
              <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} {...action.box("note")} />
              <FieldError of={action} name="note" />
            </label>
          </div>
        )}

        <Problem text={action.error} />
        <div className="buy-foot">
          <span className={cn("min-w-0 flex-1 font-medium", missing ? "text-(--tx3)" : "")}>{missing || t.count(lines.length, "{n} product · {pieces} pieces · {amount}", "{n} products · {pieces} pieces · {amount}", { pieces, amount: takaShown(total) })}</span>
          <button type="button" className="quiet" onClick={cancel}>
            {t("Cancel")}
          </button>
          <button type="submit" disabled={!!missing || action.busy}>
            {t("Save purchase")} <Key>F2</Key>
          </button>
        </div>
      </form>
    </Drawer>
    </>
  )
}

/** A scanner that types like a keyboard, while the cursor is in another box of the delivery ("How many", the cost, the
 * supplier): that box gets back what it had and the code goes to the product search, so the next pack is never lost in a
 * number or saved by its Enter. */
function useScanToSearch(form: React.RefObject<HTMLFormElement | null>, search: React.RefObject<HTMLInputElement | null>) {
  useEffect(() => {
    let keys: { key: string; at: number }[] = []
    let before: { box: HTMLInputElement; value: string } | null = null
    const press = (event: KeyboardEvent) => {
      const box = event.target as HTMLInputElement
      // the scanner module's own Enter is not a person's or a keyboard scanner's
      if (!event.isTrusted || !form.current?.contains(box) || box === search.current) return
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const last = keys.at(-1)
        if (!last || event.timeStamp - last.at > 40) {
          keys = []
          before = box.tagName === "INPUT" ? { box, value: box.value } : null
        }
        keys.push({ key: event.key, at: event.timeStamp })
        return
      }
      if (event.key !== "Enter") return
      const code = burstCode(keys)
      keys = []
      if (!code || !search.current) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (before) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(before.box, before.value)
        before.box.dispatchEvent(new Event("input", { bubbles: true }))
      }
      deliverTo(search.current, code)
    }
    window.addEventListener("keydown", press, true)
    return () => window.removeEventListener("keydown", press, true)
  }, [form, search])
}

function ProductSearch({ box, onPick, onNew }: { box: React.RefObject<HTMLInputElement | null>; onPick: (found: Found) => void; /** A product the shop does not have yet. */ onNew: (barcode: string) => void }) {
  const [typed, setTyped] = useState("")
  const [found, setFound] = useState<Found[]>([])
  const [looking, setLooking] = useState(false)
  useEffect(() => {
    const words = typed.trim()
    if (words.length < 2) return setFound([])
    setLooking(true)
    const timer = setTimeout(async () => {
      try {
        const data = await get<Schemas["ProductList"]>(`/admin/products?limit=12&q=${encodeURIComponent(words)}`)
        setFound(
          data.products.flatMap((p) =>
            p.variants.map((v) => ({
              variant: v.id,
              title: v.title === "Default" ? p.title : `${p.title} · ${v.title}`,
              barcode: v.barcode ?? "",
              sku: v.sku ?? "",
              left: v.counted ? v.on_hand - v.reserved : null,
              price: v.price_paisa,
              cost: v.cost_paisa ?? null,
            })),
          ),
        )
      } catch {
        setFound([])
      } finally {
        setLooking(false)
      }
    }, 200)
    return () => clearTimeout(timer)
  }, [typed])
  const pick = (one: Found) => {
    onPick(one)
    setTyped("")
    setFound([])
  }
  const words = typed.trim()
  // a scanned barcode (or else a SKU) that matches one product exactly is added at once
  const exact = useMemo(() => exactly(found, words), [found, words])
  useEffect(() => {
    if (exact.length === 1) pick(exact[0]!)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exact])
  return (
    <div className="relative">
      <input
        ref={box}
        type="search"
        data-scan="items"
        aria-label={t("Scan the barcode, or type the product's name")}
        placeholder={t("Scan the barcode, or type the product's name")}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault()
            const first = exact[0] ?? found[0]
            if (first) pick(first)
          }
        }}
      />
      {words.length >= 2 && !looking && found.length === 0 && (
        <p className="soft m-0 mt-1.5">
          {t.node("No product found. {add}: what you typed here is kept.", {
            add: (
              <button type="button" className="link" onClick={() => (onNew(/^\S+$/.test(words) && /\d/.test(words) ? words : ""), setTyped(""), setFound([]))}>
                {t("Add it as a new product")}
              </button>
            ),
          })}
        </p>
      )}
      {found.length > 0 && (
        <ul className="buy-found" role="listbox" aria-label={t("Products found")}>
          {found.map((one) => (
            <li key={one.variant}>
              <button type="button" className="ui-reset" onClick={() => pick(one)}>
                <span className="min-w-0 flex-1 truncate font-medium">{one.title}</span>
                <span className="text-[12.5px] text-(--tx3)">{one.left === null ? t("not counted") : t("{n} in stock", { n: one.left })}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function EditPapers({ purchase, onClose, onSaved, onLabels }: { purchase: Purchase; onClose: () => void; onSaved: () => void; onLabels: () => void }) {
  const [supplier, setSupplier] = useState(purchase.supplier)
  const [day, setDay] = useState(purchase.bought_on)
  const [invoice, setInvoice] = useState(purchase.invoice_no ?? "")
  const [note, setNote] = useState(purchase.note ?? "")
  const [tax, setTax] = useState(purchase.tax_paisa ? paisaToTaka(purchase.tax_paisa) : "")
  const action = useAction(["supplier", "bought_on", "invoice_no", "tax_paisa", "note"])
  const save = (event: FormEvent) => {
    event.preventDefault()
    action.run(async () => {
      await post(`/admin/purchases/${purchase.id}`, { supplier: supplier.trim(), bought_on: day, invoice_no: invoice.trim() || null, note: note.trim() || null, tax_paisa: tax.trim() ? takaToPaisa(tax) : 0 })
      toast(t("Purchase corrected"))
      onClose()
      onSaved()
    })
  }
  return (
    <Drawer title={t("Purchase from {supplier}", { supplier: purchase.supplier })} sub={`${dayShown(purchase.bought_on)} · ${takaShown(purchase.total_paisa)} · ${goods(purchase)}`} onClose={onClose}>
      <div className="mb-5 border-b border-(--bd) pb-4">
        <button type="button" onClick={onLabels}>
          <Printer size={16} aria-hidden /> {t("Print labels: {n}, one for each piece", { n: pieces(purchase) })}
        </button>
      </div>
      <h2>{t("Correct the papers")}</h2>
      <form onSubmit={save}>
        <label className="field">
          <span>{t("Supplier")}</span>
          <input maxLength={120} value={supplier} onChange={(e) => setSupplier(e.target.value)} {...action.box("supplier")} />
          <FieldError of={action} name="supplier" />
        </label>
        <label className="field">
          <span>{t("Day it arrived")}</span>
          <input type="date" max={dhakaDay()} value={day} onChange={(e) => setDay(e.target.value)} {...action.box("bought_on")} />
          <FieldError of={action} name="bought_on" />
        </label>
        <label className="field">
          <span>{t("Their invoice number")}</span>
          <input maxLength={60} value={invoice} onChange={(e) => setInvoice(e.target.value)} {...action.box("invoice_no")} />
          <FieldError of={action} name="invoice_no" />
        </label>
        <label className="field">
          <span>{t("VAT on their invoice (৳)")}</span>
          <input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} {...action.box("tax_paisa")} />
          <FieldError of={action} name="tax_paisa" />
        </label>
        <label className="field">
          <span>{t("Note")}</span>
          <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} {...action.box("note")} />
          <FieldError of={action} name="note" />
        </label>
        <p className="soft">{t("The goods and amounts cannot be changed. If they are wrong, delete the purchase and enter it again.")}</p>
        <Problem text={action.error} />
        <button type="submit" disabled={action.busy || !supplier.trim()}>
          {t("Save")}
        </button>
      </form>
      <div className="mt-6 border-t border-(--bd) pt-4">
        <DeletePurchase
          purchase={purchase}
          onDone={() => {
            onClose()
            onSaved()
          }}
        />
      </div>
    </Drawer>
  )
}
