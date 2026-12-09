// Every published product's stock on one screen (spec/08 §2.3): count, cost and price change in place; barcode
// labels, expiry (with its batches), write-off and codes are in the side panel; what was written off can be undone.

import { Boxes, ChevronDown, CircleSlash, Clock, Coins, Lightbulb, PackageMinus, Pencil, Plus, Printer, Tags, TriangleAlert, Undo2 } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Badge, Drawer, Key, Loading, Nothing, PageHead, Pager, Search, StatTabs, toast, useKey } from "../components/ui/kit"
import { ConnectScanner } from "../components/connect-scanner"
import { QuickProduct } from "../components/quick-product"
import { offerNewProduct } from "../logic/entry"
import { FileButtons } from "../components/ui/file-buttons"
import { SaveBox } from "../components/ui/save-box"
import { MonthPicker } from "../components/ui/month-picker"
import { dhakaDay } from "../logic/day"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { Field, Problem, useAction, useLoad } from "../ui"
import { digits, num, words as wordsFor } from "../lang"
import { LabelSheet, type LabelAsk } from "./Labels"
import { MOST_LABELS } from "../logic/labels"

const t = wordsFor("stock")

const PAGE = 50
type Row = Schemas["StockRow"]
type Status = "" | "low" | "out" | "uncounted"
type Dated = "" | "expired" | "soon"

const STANDS: Record<string, [string, "good" | "warn" | "bad" | "plain"]> = {
  in: ["In stock", "good"],
  low: ["Running low", "warn"],
  out: ["Out of stock", "bad"],
  uncounted: ["Not counted", "plain"],
}
const REASONS = [
  ["damaged", "Damaged"],
  ["expired", "Expired"],
  ["lost", "Lost or missing"],
  ["own_use", "Used in the shop"],
  ["other", "Other"],
] as const

const name = (row: Row) => (row.variant_title ? `${row.title} (${row.variant_title})` : row.title)

function expiryWords(row: Row) {
  if (!row.expiry_state) return null
  if (row.expiry_state === "expired") return t("Expired")
  const more = row.batches.length > 1 ? ` ${t("(+{n} more dates)", { n: row.batches.length - 1 })}` : ""
  return (row.expiry_state === "soon" ? t.count(row.expiry_days ?? 0, "Expires in {n} day", "Expires in {n} days") : t("Good to {month}", { month: digits(row.soonest ?? "") })) + more
}

/** `#/stock?expiry=soon` (the dashboard links here): what the address asks for. */
function datedFromAddress(): Dated {
  const asked = new URLSearchParams(location.hash.split("?")[1] ?? "").get("expiry")
  return asked === "expired" || asked === "soon" ? asked : ""
}

export function Inventory({ start }: { start: string | null }) {
  const [status, setStatus] = useState<Status>(start === "low" || start === "out" || start === "uncounted" ? start : "")
  const [words, setWords] = useState("")
  const [missing, setMissing] = useState("")
  const [category, setCategory] = useState("")
  const [dated, setDated] = useState<Dated>(datedFromAddress)
  const [offset, setOffset] = useState(0)
  const [opened, setOpened] = useState<string | null>(null)
  const [writtenOff, setWrittenOff] = useState(false)
  const [unfolded, setUnfolded] = useState<string | null>(null)
  const [printing, setPrinting] = useState<LabelAsk[] | null>(null)
  // the "new product" panel: null shut, else the barcode it starts with ("" for none)
  const [adding, setAdding] = useState<string | null>(null)
  useKey("F2", () => setAdding(""))

  const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
  for (const [key, value] of Object.entries({ status, q: words, missing, category, expiry: dated })) if (value) query.set(key, value)
  const list = useLoad(() => get<Schemas["StockList"]>(`/admin/stock?${query}`), [status, words, missing, category, dated, offset])
  const categories = useLoad(() => get<Schemas["CategoryList"]>("/admin/categories"), [])
  const written = useLoad(() => get<Schemas["WriteOffList"]>("/admin/writeoffs"), [])
  const data = list.data
  const row = data?.items.find((item) => item.variant_id === opened)
  const changed = () => {
    list.again()
    written.again()
  }

  const narrow =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setOffset(0)
    }

  const saveCount = async (item: Row, typed: string) => {
    if (!/^\d{1,6}$/.test(typed)) throw new Error(t("Enter a whole number, 0 or more"))
    await post(`/admin/variants/${item.variant_id}/stock`, { count: Number(typed) } satisfies Schemas["StockCount"])
    changed()
  }
  const saveCost = async (item: Row, typed: string) => {
    const paisa = typed ? takaToPaisa(typed) : null
    if (typed && paisa === null) throw new Error(t("The cost price is not an amount"))
    await post(`/admin/variants/${item.variant_id}`, { cost_paisa: paisa } satisfies Schemas["VariantChange"])
    changed()
  }
  const saveWas = async (item: Row, typed: string) => {
    const paisa = typed ? takaToPaisa(typed) : null
    if (typed && (paisa === null || paisa <= item.price_paisa)) throw new Error(t("The old price must be more than the selling price"))
    await post(`/admin/variants/${item.variant_id}`, { compare_at_paisa: paisa } satisfies Schemas["VariantChange"])
    changed()
  }
  const savePrice = async (item: Row, typed: string) => {
    const paisa = takaToPaisa(typed)
    if (paisa === null || paisa === 0) throw new Error(t("The selling price is an amount above 0"))
    await post(`/admin/variants/${item.variant_id}`, { price_paisa: paisa } satisfies Schemas["VariantChange"])
    changed()
  }

  const unknown = data && !list.error ? offerNewProduct(words, data.items.length, !!(status || missing || category || dated)) : null

  return (
    <>
      <PageHead title={t("Inventory")} icon={Boxes} sub={t("Stock, cost and selling price of every product, on one screen.")}>
        {/* the rare things, folded under one button */}
        <details className="head-menu">
          <summary className="button quiet">
            {t("More")} <ChevronDown size={15} aria-hidden />
          </summary>
          <div className="head-menu-list">
            <span className="soft">{t("Download the stock list")}</span>
            <FileButtons what={t("the stock list")} fallback={`stock-${dhakaDay()}`} path={(format) => `/admin/exports/stock?format=${format}`} />
            {!!written.data?.items.length && (
              <button type="button" className="quiet" onClick={() => setWrittenOff(true)}>
                <PackageMinus size={16} aria-hidden /> {t("Written off · {amount}", { amount: takaShown(written.data.loss_paisa) })}
              </button>
            )}
          </div>
        </details>
        <a className="button quiet" href="#/stock/waiting">
          <Clock size={16} aria-hidden /> {t("Waiting for stock")}
        </a>
        <button type="button" onClick={() => setAdding("")}>
          <Plus size={16} aria-hidden /> {t("Add product")} <Key>F2</Key>
        </button>
      </PageHead>

      {data && (
        <StatTabs<Status | "value">
          label={t("Which stock")}
          value={status}
          onChange={(key) => key !== "value" && narrow(setStatus)(key)}
          items={[
            { key: "", label: t("All products"), count: data.counts.all, hint: t("published"), icon: Boxes, tone: "plain" },
            { key: "low", label: t("Running low"), count: data.counts.low, hint: t("5 or fewer left"), icon: TriangleAlert, tone: "warn" },
            { key: "out", label: t("Out of stock"), count: data.counts.out, hint: t("cannot be sold"), icon: CircleSlash, tone: "bad" },
            { key: "uncounted", label: t("No quantity yet"), count: data.counts.uncounted, hint: t("count them to track"), icon: PackageMinus, tone: "plain" },
            { key: "value", fixed: true, label: t("Stock value"), count: takaShown(data.value_paisa), hint: t.count(data.units, "{n} piece, at cost", "{n} pieces, at cost"), icon: Coins, tone: "good" },
          ]}
        />
      )}

      <p className="tip keyboard-tip">
        <Lightbulb size={16} className="flex-none text-(--acc)" aria-hidden />
        {t("Type a number and press Enter: it saves and moves to the next product. Count, cost and price all save the same way.")}
      </p>
      <div className="row">
        <Search label={t("Scan a barcode, or type a name")} focus scan onSearch={narrow(setWords)} />
        <ConnectScanner />
        {!!categories.data?.categories.length && (
          <select aria-label={t("Category")} value={category} onChange={(e) => narrow(setCategory)(e.target.value)} className="w-auto!">
            <option value="">{t("Any category")}</option>
            {categories.data.categories
              .filter((c) => !c.parent_id)
              .flatMap((top) => [top, ...categories.data!.categories.filter((c) => c.parent_id === top.id)])
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.parent_id ? `— ${c.name}` : c.name}
                </option>
              ))}
          </select>
        )}
        <select aria-label={t("Expiry")} value={dated} onChange={(e) => narrow(setDated)(e.target.value as Dated)} className="w-auto!">
          <option value="">{t("Any expiry")}</option>
          <option value="expired">{data ? t("Expired ({n})", { n: data.counts.expired }) : t("Expired")}</option>
          <option value="soon">{data ? t("Expiring soon ({n})", { n: data.counts.expiring }) : t("Expiring soon")}</option>
        </select>
        <select aria-label={t("Missing something")} value={missing} onChange={(e) => narrow(setMissing)(e.target.value)} className="w-auto!">
          <option value="">{t("Missing something?")}</option>
          <option value="cost">{t("No cost price")}</option>
          <option value="barcode">{t("No barcode")}</option>
          <option value="expiry">{t("No expiry date")}</option>
          <option value="page">{t("Page details missing")}</option>
        </select>
      </div>

      <Problem text={list.error} />
      {!data && !list.error && <Loading />}
      {unknown && (
        <div className="card till-unknown" role="status">
          <strong>{t("No product has barcode {code} yet.", { code: unknown })}</strong>
          <div className="mt-2">
            <button type="button" onClick={() => setAdding(unknown)}>
              <Plus size={16} aria-hidden /> {t("Add it as a new product")}
            </button>
          </div>
        </div>
      )}
      {adding !== null && (
        <QuickProduct
          barcode={adding || undefined}
          onClose={() => setAdding(null)}
          onAdded={(_, another) => {
            if (!another) setAdding(null)
            list.again()
          }}
        />
      )}
      {data && data.items.length === 0 && !unknown && <Nothing icon={Boxes} title={words || missing || status || category || dated ? t("No product matches") : t("No published products yet")} />}

      {!!data?.items.length && (
        <div className="card p-0!">
          <div className="stock-row hidden! py-2.5! text-[12px] font-semibold tracking-[0.06em] text-(--tx3) uppercase lg:grid!">
            <span>{t("Product")}</span>
            <span className="text-center">{t("Quantity in stock")}</span>
            <span className="text-right">{t("Cost price ৳")}</span>
            <span className="text-right">{t("Selling price ৳")}</span>
            <span>{t("Profit each")}</span>
            <span>{t("Status")}</span>
          </div>
          {data.items.map((item) => {
            const open = unfolded === item.variant_id
            const profit = item.cost_paisa == null ? null : item.price_paisa - item.cost_paisa
            const fold = cn(!open && "max-lg:hidden")
            return (
              <div key={item.variant_id} data-stock={name(item)} className="stock-row border-t border-(--bd)">
                <div className="product col-span-2 lg:col-span-1">
                  {item.thumbnail ? <img src={item.thumbnail} alt="" className="h-11! w-11!" /> : <span className="nophoto h-11! w-11!">{t("No photo")}</span>}
                  <span>
                    <span className="flex items-center gap-1.5">
                      <button type="button" className="name-button truncate text-left font-semibold" onClick={() => setOpened(item.variant_id)}>
                        {name(item)}
                      </button>
                      <a href={`#/products/${item.product_id}`} aria-label={t("Edit the name, photo or category of {name}", { name: name(item) })} className="tap inline-grid flex-none place-items-center text-(--tx3)">
                        <Pencil size={13} aria-hidden />
                      </a>
                    </span>
                    <span className="soft flex flex-wrap items-center gap-x-2">
                      <button type="button" className="link" onClick={() => setOpened(item.variant_id)}>
                        {expiryWords(item) ?? t("+ Add expiry")}
                      </button>
                      {item.reserved > 0 && <span>{t("{n} held for orders", { n: item.reserved })}</span>}
                      {missing === "page" && (
                        <a href={`#/products/${item.product_id}`}>{t("Page {done} of {total}: fill in", { done: item.page_done, total: item.page_total })}</a>
                      )}
                    </span>
                  </span>
                </div>
                <SaveBox stepper short={t("In stock")} label={t("In stock: {name}", { name: name(item) })} column="count" value={item.on_hand == null ? "" : String(item.on_hand)} placeholder="–" onSave={(typed) => saveCount(item, typed)} />
                <div className={cn(fold, "max-lg:order-3")}>
                  <SaveBox short={t("Cost price ৳")} label={t("Cost price: {name}", { name: name(item) })} column="cost" value={item.cost_paisa == null ? "" : paisaToTaka(item.cost_paisa)} placeholder="–" onSave={(typed) => saveCost(item, typed)} />
                </div>
                <div className="grid gap-1">
                  <SaveBox short={t("Selling price ৳")} label={t("Selling price: {name}", { name: name(item) })} column="price" value={paisaToTaka(item.price_paisa)} onSave={(typed) => savePrice(item, typed)} />
                  <div className={cn(fold)}>
                    <SaveBox struck short={t("Old price ৳")} label={t("Old price: {name}", { name: name(item) })} column="was" value={item.compare_at_paisa == null ? "" : paisaToTaka(item.compare_at_paisa)} placeholder={t("Old price")} onSave={(typed) => saveWas(item, typed)} />
                  </div>
                </div>
                <span className={cn("text-[13px] tabular-nums max-lg:order-3", fold)}>
                  {profit == null ? (
                    <span className="text-(--tx3)">{t("– no cost")}</span>
                  ) : profit < 0 ? (
                    <Badge tone="bad">{t("Loss {amount}", { amount: takaShown(-profit) })}</Badge>
                  ) : (
                    <>
                      <span className="font-semibold text-(--good)">{takaShown(profit)}</span>
                      <span className="text-(--tx3)"> · {num(item.price_paisa ? Math.round((profit / item.price_paisa) * 100) : 0)}%</span>
                    </>
                  )}
                </span>
                <span className="col-span-2 flex flex-wrap items-center gap-1.5 max-lg:order-4 lg:col-span-1">
                  <Badge tone={STANDS[item.status]?.[1]}>{t(STANDS[item.status]?.[0] ?? "")}</Badge>
                  {item.expiry_state === "expired" && <Badge tone="bad">{t("expired")}</Badge>}
                  {item.expiry_state === "soon" && <Badge tone="warn">{t("expiring")}</Badge>}
                  <button type="button" className={cn("link", fold)} onClick={() => setOpened(item.variant_id)}>
                    {t("Labels, write off")}
                  </button>
                  <button type="button" className="link ml-auto lg:hidden" aria-expanded={open} onClick={() => setUnfolded(open ? null : item.variant_id)}>
                    {open ? t("Less ▴") : t("Cost, expiry ▾")}
                  </button>
                </span>
              </div>
            )
          })}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}

      {row && (
        <Details
          key={row.variant_id}
          row={row}
          onClose={() => setOpened(null)}
          onChange={changed}
          onLabels={(count) => {
            // the side panel closes first: the labels open over the screen
            setOpened(null)
            setPrinting([{ variant: row.variant_id, count }])
          }}
        />
      )}
      {printing && <LabelSheet asked={printing} onClose={() => setPrinting(null)} onMade={changed} />}
      {writtenOff && written.data && <WrittenOff data={written.data} onClose={() => setWrittenOff(false)} onChange={changed} />}
    </>
  )
}

function Details({ row, onClose, onChange, onLabels }: { row: Row; onClose: () => void; onChange: () => void; onLabels: (count: number) => void }) {
  const [labels, setLabels] = useState(String(Math.min(MOST_LABELS, Math.max(1, row.on_hand ?? 1))))
  const labelsOk = /^\d{1,3}$/.test(labels) && Number(labels) >= 1 && Number(labels) <= MOST_LABELS
  const [expiry, setExpiry] = useState(row.expiry ?? "")
  const [barcode, setBarcode] = useState(row.barcode ?? "")
  const [quantity, setQuantity] = useState("1")
  const [reason, setReason] = useState<(typeof REASONS)[number][0]>("damaged")
  // one key for this write-off: pressing again after a lost connection does not take the pieces twice
  const [key, setKey] = useState(newKey)
  const details = useAction()
  const writing = useAction()
  const free = row.available ?? 0
  const thisYear = Number(dhakaDay().slice(0, 4))
  const loss = row.cost_paisa == null || !/^\d{1,6}$/.test(quantity) ? null : row.cost_paisa * Number(quantity)

  const save = (event: FormEvent) => {
    event.preventDefault()
    details.run(async () => {
      await post(`/admin/variants/${row.variant_id}`, { barcode: barcode.trim() || null } satisfies Schemas["VariantChange"])
      if ((expiry || null) !== row.expiry) await post(`/admin/products/${row.product_id}/expiry`, { expiry: expiry || null } satisfies Schemas["ExpiryChange"])
      toast(t("Saved"))
      onChange()
    })
  }
  const writeOff = (event: FormEvent) => {
    event.preventDefault()
    writing.run(async () => {
      if (!/^\d{1,6}$/.test(quantity) || Number(quantity) < 1) throw new Error(t("Say how many pieces"))
      const added = await post<Schemas["WriteOffAdded"]>("/admin/writeoffs", { variant_id: row.variant_id, quantity: Number(quantity), reason, key } satisfies Schemas["NewWriteOff"])
      toast(t("{n} written off · loss {amount}", { n: added.writeoff.quantity, amount: takaShown(added.writeoff.loss_paisa) }))
      setKey(newKey())
      setQuantity("1")
      onChange()
    })
  }

  return (
    <Drawer title={name(row)} sub={row.sku ?? undefined} onClose={onClose}>
      <form
        className="mb-5 border-b border-(--bd) pb-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (labelsOk) onLabels(Number(labels))
        }}
      >
        <h2 className="flex items-center gap-2">
          <Tags size={17} aria-hidden /> {t("Barcode labels")}
        </h2>
        <div className="flex items-end gap-2">
          <Field label={t("How many labels")}>
            <input inputMode="numeric" value={labels} onChange={(e) => setLabels(e.target.value.replace(/\D/g, ""))} aria-invalid={!labelsOk} />
          </Field>
          <button type="submit" disabled={!labelsOk} className="mb-3">
            <Printer size={16} aria-hidden /> {t("Print labels")}
          </button>
        </div>
        <p className="soft m-0!">{row.barcode ? t("Name, price and barcode {code}.", { code: row.barcode }) : t("No barcode yet: the shop's own is made when you print, and the till will know it.")}</p>
      </form>

      {row.batches.length > 0 && (
        <div className="mb-5 border-b border-(--bd) pb-4">
          <h2>{t("On the shelf, by expiry")}</h2>
          {row.batches.map((batch) => (
            <div key={batch.expiry} className="flex items-center justify-between gap-3 py-1.5">
              <span>{t("{n} pieces", { n: batch.pieces })}</span>
              <span className="flex items-center gap-2">
                {digits(batch.expiry)}
                {batch.expiry_state === "expired" && <Badge tone="bad">{t("expired")}</Badge>}
                {batch.expiry_state === "soon" && <Badge tone="warn">{t("expiring")}</Badge>}
              </span>
            </div>
          ))}
          <p className="soft m-0!">{t("One line per dated delivery. The oldest pieces are taken to be sold first.")}</p>
        </div>
      )}

      <form onSubmit={save}>
        <Field label={t("Barcode")}>
          <input data-scan value={barcode} maxLength={100} onChange={(e) => setBarcode(e.target.value)} />
        </Field>
        <div className="field">
          <span>{t("Expiry month printed on the pack")}</span>
          <MonthPicker label={t("Expiry")} optional value={expiry} onChange={setExpiry} years={[thisYear - 2, thisYear + 10]} />
        </div>
        <Problem text={details.error} />
        <button type="submit" disabled={details.busy}>
          {t("Save details")}
        </button>
      </form>

      <form onSubmit={writeOff} className="mt-5 border-t border-(--bd) pt-4">
        <h2>{t("Write off")}</h2>
        {row.on_hand == null || free < 1 ? (
          <p className="soft">{t("Only counted pieces that are not held for orders can be written off.")}</p>
        ) : (
          <>
            <div className="fields">
              <Field label={t("How many (up to {n})", { n: free })}>
                <input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </Field>
              <Field label={t("Why")}>
                <select value={reason} onChange={(e) => setReason(e.target.value as typeof reason)}>
                  {REASONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {t(label)}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <p className="soft">{loss == null ? t("Comes off stock. It has no cost price, so no loss is counted.") : t("Loss {amount}", { amount: takaShown(loss) })}</p>
            <Problem text={writing.error} />
            <button type="submit" className="danger" disabled={writing.busy}>
              {t("Write off")}
            </button>
          </>
        )}
      </form>
    </Drawer>
  )
}

function WrittenOff({ data, onClose, onChange }: { data: Schemas["WriteOffList"]; onClose: () => void; onChange: () => void }) {
  const action = useAction()
  const undo = (id: string) =>
    action.run(async () => {
      await remove(`/admin/writeoffs/${id}`)
      toast(t("Write-off undone"))
      onChange()
    })
  return (
    <Drawer title={t("Written off")} sub={t("Last 30 days · {amount}", { amount: takaShown(data.loss_paisa) })} onClose={onClose}>
      <Problem text={action.error} />
      {data.items.length === 0 && <p className="soft">{t("Nothing written off.")}</p>}
      {data.items.map((one) => (
        <div key={one.id} className="flex items-center gap-3 border-b border-(--bd) py-2.5">
          <div className="min-w-0 flex-1">
            <div className="truncate font-semibold">
              {num(one.quantity)} × {one.title}
            </div>
            <div className="soft">
              {digits(one.day)} · {t(REASONS.find(([value]) => value === one.reason)?.[1] ?? one.reason)} · {takaShown(one.loss_paisa)}
            </div>
          </div>
          <button type="button" className="quiet" disabled={action.busy} onClick={() => undo(one.id)}>
            <Undo2 size={15} aria-hidden /> {t("Undo")}
          </button>
        </div>
      ))}
    </Drawer>
  )
}
