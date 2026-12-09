// Counter sale, the till (spec/08 §2.2, spec/03): scan or pick products, take cash, bKash or card (typed by hand, no
// gateway), give credit, hold a sale, take returns, collect dues, close the day and print the receipt. For the owner
// and the cashier. Every amount is worked out again on the server; what it answers is what was sold.

import { Banknote, Bell, BellOff, ChevronDown, CreditCard, Gift, HandCoins, Lock, Minus, Pause, Pencil, Plus, Printer, Receipt, RotateCcw, ScanBarcode, ScrollText, ShoppingBag, Smartphone, Trash2, Undo2, Wallet, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Badge, Drawer, Empty, Key, Loading, PageHead, Pager, toast, useKey } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { play, setSoundOn, soundOn } from "../logic/sound"
import { inBatches, shownLayout, mostOff, phoneTyped, phoneValid, pointsUsable, preview, quickCash, scanBurst, tillParts, trxTyped, trxValid } from "../logic/till"
import { Problem, useAction, useLoad } from "../ui"
import { openReceipt } from "./Receipt"
import { QuickProduct } from "../components/quick-product"
import { ConnectScanner } from "../components/connect-scanner"
import { ListEntry } from "./counter/ListEntry"
import { named, QuantityBox, tillScanBox, UnknownBarcode, useScanBox, type Item, type Line } from "./counter/shared"
import { deliverTo } from "../logic/scanner"
import { num, when, words } from "../lang"

const t = words("counter")

type Sale = Schemas["CounterSale"]
type Day = Schemas["CounterDay"]
type Method = "cash" | "bkash" | "card" | "due"

const METHODS: { key: Method; label: string; key2: string; icon: typeof Banknote; tone: string }[] = [
  { key: "cash", label: "Cash", key2: "F7", icon: Banknote, tone: "till-cash" },
  { key: "bkash", label: "bKash", key2: "F8", icon: Smartphone, tone: "till-bkash" },
  { key: "card", label: "Card", key2: "F9", icon: CreditCard, tone: "till-card" },
  { key: "due", label: "Credit", key2: "", icon: HandCoins, tone: "till-due" },
]
const LABEL: Record<string, string> = { cash: "Cash", bkash: "bKash", card: "Card", due: "Credit" }
const time = (at: string) => when(at, { hour: "2-digit", minute: "2-digit" })
const dayTime = (at: string) => when(at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
const partsText = (sale: Sale) =>
  (["cash", "bkash", "card", "due"] as const)
    .filter((m) => sale.parts[`${m}_paisa`] > 0)
    .map((m) => `${t(LABEL[m] ?? m)} ${takaShown(sale.parts[`${m}_paisa`])}`)
    .join(" + ")

const KEYS_LIST: [string, string][] = [["F2", "Take payment"], ["F3", "Product box"], ["F4", "Return"], ["F6", "Hold this sale"], ["F10", "Close the day"]]
const KEYS_ONE_SCREEN: [string, string][] = [["F2", "Confirm payment"], ["F3", "Product box"], ["F4", "Return"], ["F6", "Hold this sale"], ["F7", "Cash"], ["F8", "bKash"], ["F9", "Card"], ["F10", "Close the day"]]

const RECENT = "till-recent-items"
const readRecent = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(RECENT) ?? "[]") as string[]
  } catch {
    return []
  }
}
const remember = (id: string) => {
  try {
    localStorage.setItem(RECENT, JSON.stringify([id, ...readRecent().filter((r) => r !== id)].slice(0, 12)))
  } catch {
    // only a convenience of this browser
  }
}

export function Counter({ me, start = null, returning = null }: { me: Schemas["Staff"]; start?: "dues" | null; /** a receipt to take back, from the earlier sales */ returning?: string | null }) {
  const owner = me.role === "owner"
  const [step, setStep] = useState<"products" | "pay" | "done">("products")
  const [lines, setLines] = useState<Line[]>([])
  const [done, setDone] = useState<Sale | null>(null)
  const [drawer, setDrawer] = useState<null | "return" | "dues" | "close">(returning ? "return" : start)
  const [returnCode, setReturnCode] = useState(returning ?? "")
  // goes up after a sale or a return, so the product cards show the new stock
  const [shelf, setShelf] = useState(0)
  const day = useLoad(() => get<Day>("/admin/counter"), [])
  const held = useLoad(() => get<Schemas["CounterHeldList"]>("/admin/counter/held"), [])
  useEffect(() => {
    const timers = [setInterval(day.again, 60_000), setInterval(held.again, 30_000)]
    return () => timers.forEach(clearInterval)
  }, [day.again, held.again])

  const openReturn = (code = "") => {
    setReturnCode(code)
    setDrawer("return")
  }
  // a product being added: its panel has the keyboard, the till's keys wait
  const adding = useRef(false)
  useKey("F4", () => !adding.current && openReturn())
  useKey("F10", () => !adding.current && setDrawer("close"))

  // the screen the owner chose, read once as the till opens: it never changes under a sale being rung up
  const [chosen, setChosen] = useState<string | null>(null)
  useEffect(() => {
    if (chosen === null && (day.data || day.error)) setChosen(day.data?.till_layout ?? "tiles")
  }, [chosen, day.data, day.error])
  const [width, setWidth] = useState(() => window.innerWidth)
  useEffect(() => {
    const measure = () => setWidth(window.innerWidth)
    window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [])
  const layout = chosen === null ? null : shownLayout(chosen, width)
  const oneScreen = layout === "one_screen"
  // goes up when a sale is cleared away, so the payment panel starts empty again
  const [round, setRound] = useState(0)

  const [sound, setSound] = useState(soundOn)
  const [sheet, setSheet] = useState(false)
  const [more, setMore] = useState(false)

  // While a sale is being saved nothing about it may change: the list is cleared when the answer comes, so a product
  // added meanwhile would leave the shop unpaid.
  const saving = useRef(false)
  const stillSaving = () => {
    if (!saving.current) return false
    play("error")
    toast(t("Wait, the sale is being saved"), true)
    return true
  }

  /** `scanned`: the serial scanner has beeped for it already. */
  const add = (item: Item, { scanned = false }: { scanned?: boolean } = {}) => {
    if (stillSaving()) return
    // a scan on the "Sale complete" step starts the next customer's sale
    const fresh = step === "done"
    if (fresh) (setDone(null), setStep("products"))
    const have = fresh ? 0 : (lines.find((l) => l.item.variant_id === item.variant_id)?.quantity ?? 0)
    if (item.available !== null && item.available !== undefined && have + 1 > item.available) {
      play("error")
      toast(item.available <= 0 ? t("{item}: out of stock", { item: named(item) }) : t("Only {n} of {item} in stock", { n: item.available, item: named(item) }), true)
      return
    }
    play("add", { scanned })
    // a phone buzzes, so the cashier feels the add without looking
    navigator.vibrate?.(8)
    remember(item.variant_id)
    setLines((now) => (now.some((l) => l.item.variant_id === item.variant_id) ? now.map((l) => (l.item.variant_id === item.variant_id ? { ...l, quantity: l.quantity + 1 } : l)) : [...now, { item, quantity: 1, off: 0 }]))
  }
  const setQuantity = (variant: string, quantity: number) => {
    if (stillSaving()) return
    setLines((now) => now.flatMap((l) => (l.item.variant_id !== variant ? [l] : quantity <= 0 ? [] : [{ ...l, quantity: Math.min(quantity, l.item.available ?? 999, 999) }])))
  }
  const setOff = (variant: string, off: number) => {
    if (stillSaving()) return
    setLines((now) => now.map((l) => (l.item.variant_id === variant ? { ...l, off } : l)))
  }
  const clear = () => {
    setLines([])
    setStep("products")
    setRound((n) => n + 1)
  }

  const cancel = () => {
    if (!stillSaving()) clear()
  }

  const holdLines = (now: Line[]) => post("/admin/counter/held", { lines: now.map((l) => ({ variant_id: l.item.variant_id, quantity: l.quantity, off_paisa: l.off })), phone: "", discount: "" })
  const hold = async () => {
    if (!lines.length) return true
    if (stillSaving()) return false
    try {
      await holdLines(lines)
      toast(t("Sale put on hold"))
      clear()
      setSheet(false)
      held.again()
      return true
    } catch (problem) {
      play("error")
      toast((problem as Error).message, true)
      return false
    }
  }
  // an unknown barcode that is a new product: added in a panel over the till, then put on the sale
  const [quick, setQuick] = useState<string | null>(null)
  adding.current = quick !== null
  const onNewProduct = (barcode: string) => setQuick(barcode)
  const quickAdded = async (product: Schemas["Product"], another: boolean) => {
    if (!another) setQuick(null)
    setShelf((n) => n + 1)
    const variant = product.variants[0]
    if (!variant) return
    try {
      const found = await get<Schemas["CounterItems"]>(`/admin/counter/items?ids=${variant.id}`)
      const item = found.items[0]
      if (item) add(item)
    } catch (problem) {
      toast((problem as Error).message, true)
    }
  }
  /** The sale lives only on this screen: before leaving for another one it is put on hold. */
  const toEarlier = async (event: { preventDefault: () => void }) => {
    if (!lines.length) return
    event.preventDefault()
    if (await hold()) location.hash = "#/counter-sales"
  }
  const takeBack = async (one: Schemas["CounterHeld"]) => {
    if (stillSaving()) return
    try {
      const wanted = one.lines
      // the server gives at most 24 for one request: every piece must have arrived before the held copy is removed
      const answers = await Promise.all(inBatches(wanted.map((l) => l.variant_id), 24).map((ids) => get<Schemas["CounterItems"]>(`/admin/counter/items?ids=${ids.join(",")}`)))
      const found = { items: answers.flatMap((answer) => answer.items) }
      if (lines.length) await holdLines(lines)
      await remove(`/admin/counter/held/${one.id}`)
      const back = wanted.flatMap((l) => {
        const item = found.items.find((i) => i.variant_id === l.variant_id)
        // a discount bigger than the line at today's price is dropped
        return item ? [{ item, quantity: l.quantity, off: (l.off_paisa ?? 0) <= item.price_paisa * l.quantity ? (l.off_paisa ?? 0) : 0 }] : []
      })
      if (back.length < wanted.length) toast(t("Some products of the held sale are no longer in the shop"), true)
      setLines(back)
      setStep("products")
      setRound((n) => n + 1)
      setSheet(false)
      held.again()
    } catch (problem) {
      play("error")
      toast((problem as Error).message, true)
    }
  }

  const total = useMemo(() => preview(lines.map((l) => ({ price: l.item.price_paisa, quantity: l.quantity, rate: l.item.tax_rate_bp, off: l.off })), 0, day.data?.tax ?? { on: false, included: true }), [lines, day.data])
  const pieces = lines.reduce((n, l) => n + l.quantity, 0)

  // on the pay step F2 confirms the payment (Pay has its own)
  useKey("F2", () => {
    if (adding.current) return
    // on one screen the payment is already open, and F2 is its own
    if (step === "products" && lines.length && !oneScreen) setStep("pay")
    else if (step === "done") (setDone(null), setStep("products"))
  })
  const parts = tillParts(step)
  const toPay = () => {
    if (!lines.length) return
    setSheet(false)
    setStep("pay")
  }
  const heldList = <Held held={held.data?.held ?? []} onTakeBack={takeBack} onThrow={async (id) => (await remove(`/admin/counter/held/${id}`).catch(() => null), held.again())} />
  const bag = (
    <Bag
      showLines={layout !== "list"}
      lines={lines}
      pieces={pieces}
      total={total.payable}
      tax={day.data?.tax}
      taxAmount={total.tax}
      onQuantity={setQuantity}
      onOff={setOff}
      onPay={toPay}
      onHold={hold}
      onCancel={() => (cancel(), setSheet(false))}
      heldList={heldList}
    />
  )
  const heldCount = held.data?.held.length ?? 0
  const sold = (sale: Sale) => {
    play("sale")
    navigator.vibrate?.([18, 40, 18])
    setDone(sale)
    setLines([])
    setStep("done")
    day.again()
    setShelf((n) => n + 1)
  }
  const step1 = (by: 1 | -1) => {
    const last = lines[lines.length - 1]
    if (last) setQuantity(last.item.variant_id, last.quantity + by)
  }

  return (
    <>
      {quick !== null && <QuickProduct barcode={quick} onClose={() => setQuick(null)} onAdded={quickAdded} />}
      <div className={cn("till-head", step === "pay" && "max-lg:hidden")}>
      <PageHead title={t("Counter sale")} icon={ShoppingBag} sub={owner ? undefined : t("Signed in as {name}, cashier.", { name: me.name })}>
        {day.data && <DayFigures day={day.data} />}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="quiet" onClick={() => openReturn()}>
            <RotateCcw size={16} aria-hidden /> {t("Return")} <Key>F4</Key>
          </button>
          <div className="till-more" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMore(false)}>
            <button type="button" className="quiet" aria-expanded={more} onClick={() => setMore(!more)}>
              {t("More")} <ChevronDown size={15} aria-hidden />
            </button>
            {more && (
              <div className="till-more-menu card" role="menu">
                {owner && (
                  <a role="menuitem" className="button quiet no-underline" href="#/counter-sales" onClick={(e) => void toEarlier(e)}>
                    <ScrollText size={16} aria-hidden /> {t("Earlier sales")}
                  </a>
                )}
                <button type="button" role="menuitem" className="quiet" onClick={() => (setMore(false), setDrawer("dues"))}>
                  <HandCoins size={16} aria-hidden /> {t("Dues")}
                </button>
                <button type="button" role="menuitem" className="quiet" onClick={() => (setMore(false), setDrawer("close"))}>
                  <Lock size={16} aria-hidden /> {t("Close the day")} <Key>F10</Key>
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            className="quiet px-2!"
            aria-pressed={sound}
            aria-label={sound ? t("Till sounds on: tap to mute") : t("Till sounds off: tap to turn on")}
            title={sound ? t("Till sounds on: tap to mute") : t("Till sounds off: tap to turn on")}
            onClick={() => {
              setSoundOn(!sound)
              setSound(!sound)
            }}
          >
            {sound ? <Bell size={16} aria-hidden /> : <BellOff size={16} aria-hidden />}
          </button>
        </div>
      </PageHead>
      </div>

      <Problem text={day.error} />

      {/* paying never takes the cashier to another page: the products (or the typed list) stay, and the side pays */}
      <div className={cn("till-layout", layout === "list" && "till-with-list", oneScreen && "till-one", step === "products" && (lines.length > 0 || heldCount > 0) && "till-room")}>
        <section className="min-w-0">
          {/* nothing to enter into until the screen is known: a scan must not go to one that is about to be replaced */}
          {layout === null && <Loading rows={3} />}
          {layout === "tiles" && (
            <Products
              shelf={shelf}
              lines={lines}
              onAdd={add}
              onReceipt={openReturn}
              onPay={toPay}
              onNewProduct={owner ? onNewProduct : undefined}
              onStep={step1}
              categories={day.data?.categories ?? []}
              active={step === "products"}
              scans={step !== "pay"}
            />
          )}
          {(layout === "list" || oneScreen) && (
            <ListEntry
              lines={lines}
              onAdd={add}
              onReceipt={openReturn}
              onEmptyEnter={() => {
                if (!lines.length) return
                if (oneScreen) document.querySelector<HTMLInputElement>(".till-pay input[inputmode=decimal]")?.focus()
                else toPay()
              }}
              onStep={step1}
              active={step !== "pay"}
              scans={step !== "pay"}
              onQuantity={setQuantity}
              onOff={setOff}
              onHold={() => void hold()}
              onNewProduct={owner ? onNewProduct : undefined}
              keys={oneScreen ? KEYS_ONE_SCREEN : KEYS_LIST}
            />
          )}
        </section>
        <aside className={cn("till-side", parts.side === "hidden" && "max-lg:hidden", parts.sheet && "till-sheet")}>
          {step === "products" && !sheet && !oneScreen && layout !== null && bag}
          {step === "pay" && <PayScanBox />}
          {(step === "pay" || (oneScreen && step === "products")) && day.data && (
            <Pay
              key={round}
              lines={lines}
              day={day.data}
              onBack={() => setStep("products")}
              onSold={sold}
              saving={saving}
              open={oneScreen && step === "products" ? { onHold: () => void hold(), onCancel: cancel } : undefined}
            />
          )}
          {oneScreen && step === "products" && heldCount > 0 && <div className="card till-held-card">{heldList}</div>}
          {step === "done" && done && (
            <Done
              sale={done}
              onNext={() => {
                setDone(null)
                setStep("products")
              }}
              onUndo={() => openReturn(done.receipt)}
            />
          )}
        </aside>
      </div>

      {/* on a phone: the total and Pay stay at the bottom; the sale list opens as a sheet */}
      {step === "products" && (lines.length > 0 || heldCount > 0) && (
        <div className="till-paybar lg:hidden">
          <button type="button" className="quiet till-paybar-list" onClick={() => setSheet(true)}>
            <span className="block text-[12px] text-(--tx3)">{lines.length ? t.count(pieces, "{n} piece", "{n} pieces") : t("On hold ({n})", { n: heldCount })}</span>
            <strong className="text-[20px] tabular-nums">{takaShown(total.payable)}</strong>
          </button>
          <button type="button" className="till-paybar-pay" disabled={!lines.length} onClick={toPay}>
            <Wallet size={18} aria-hidden /> {t("Pay")}
          </button>
        </div>
      )}
      {sheet && (
        <Drawer title={t("Sale")} onClose={() => setSheet(false)}>
          {bag}
        </Drawer>
      )}

      {step !== "pay" && day.data && <TodaysSales day={day.data} owner={owner} onReturn={openReturn} onChanged={day.again} onEarlier={toEarlier} />}

      {drawer === "return" && <ReturnDrawer code={returnCode} onClose={() => setDrawer(null)} onDone={() => (day.again(), setShelf((n) => n + 1))} />}
      {drawer === "dues" && <DuesDrawer onClose={() => setDrawer(null)} onDone={day.again} />}
      {drawer === "close" && <CloseDrawer owner={owner} onClose={() => setDrawer(null)} />}
    </>
  )
}

function DayFigures({ day }: { day: Day }) {
  const refunds = day.refunds.cash_paisa + day.refunds.bkash_paisa + day.refunds.card_paisa
  return (
    <dl className="till-day" aria-label={t("Today at the till")}>
      <div>
        <dt>{t("Today")}</dt>
        <dd>
          {takaShown(day.total_paisa)} · {t.count(day.count, "{n} sale", "{n} sales")}
        </dd>
      </div>
      <div className="till-cash">
        <dt>{t("Cash")}</dt>
        <dd>{takaShown(day.taken.cash_paisa)}</dd>
      </div>
      <div className="till-bkash">
        <dt>{t("bKash")}</dt>
        <dd>{takaShown(day.taken.bkash_paisa)}</dd>
      </div>
      <div className="till-card">
        <dt>{t("Card")}</dt>
        <dd>{takaShown(day.taken.card_paisa)}</dd>
      </div>
      {day.credit_paisa > 0 && (
        <div className="till-due">
          <dt>{t("Sold on credit")}</dt>
          <dd>{takaShown(day.credit_paisa)}</dd>
        </div>
      )}
      {refunds > 0 && (
        <div className="till-refund">
          <dt>{t("Refunds, already taken off")}</dt>
          <dd>{takaShown(refunds)}</dd>
        </div>
      )}
    </dl>
  )
}

function Products({
  shelf,
  lines,
  onAdd,
  onReceipt,
  onPay,
  onNewProduct,
  onStep,
  categories,
  active,
  scans,
}: {
  shelf: number
  lines: Line[]
  onAdd: (item: Item, how?: { scanned?: boolean }) => void
  onReceipt: (code: string) => void
  onPay: () => void
  /** An unknown barcode is a new product. Only the owner may add one. */
  onNewProduct?: (barcode: string) => void
  /** One more or one fewer of the last product added: + and - in the empty scan box. */
  onStep: (by: 1 | -1) => void
  categories: Schemas["CounterCategory"][]
  /** Typing anywhere comes to the scan box. */
  active: boolean
  /** The serial scanner's codes come to the scan box (not while paying). */
  scans: boolean
}) {
  const [tab, setTab] = useState<string>("all")
  const [offset, setOffset] = useState(0)
  const { typed, words, unknown, setUnknown, clear, scan, pick, field } = useScanBox({ onAdd, onReceipt, onEmptyEnter: () => lines.length && onPay(), onStep, active })
  const recent = tab === "recent" ? readRecent() : []
  const path = words
    ? `/admin/counter/items?q=${encodeURIComponent(words)}`
    : tab === "recent"
      ? `/admin/counter/items?ids=${recent.join(",")}`
      : `/admin/counter/items?offset=${offset}&limit=40${tab === "all" ? "" : `&category_id=${tab}`}`
  const items = useLoad(() => get<Schemas["CounterItems"]>(path), [path, shelf])

  const inSale = (id: string) => lines.find((l) => l.item.variant_id === id)?.quantity ?? 0
  return (
    <>
      <form onSubmit={scan} className="till-scan">
        <ScanBarcode size={18} aria-hidden className="text-(--tx3)" />
        <input {...field} data-scan={scans || undefined} aria-label={t("Scan or search")} placeholder={t("Scan, or type a name")} />
        {(words || typed) && (
          <button type="button" className="quiet" onClick={clear}>
            {t("Clear")}
          </button>
        )}
        <ConnectScanner />
      </form>
      {unknown && <UnknownBarcode code={unknown} onForget={() => setUnknown("")} onNewProduct={onNewProduct} />}
      {!words && (
        <div className="till-tabs" role="group" aria-label={t("Product groups")}>
          {[{ id: "all", name: "All" }, ...(readRecent().length ? [{ id: "recent", name: "Recent" }] : []), ...categories].map((c) => (
            <button key={c.id} type="button" aria-pressed={tab === c.id} onClick={() => (setTab(c.id), setOffset(0))}>
              {c.id === "all" || c.id === "recent" ? t(c.name) : c.name}
            </button>
          ))}
        </div>
      )}
      {words && <p className="soft my-2!">{t("Results for “{words}”", { words })}</p>}
      <Problem text={items.error} />
      {!items.data && !items.error && <Loading rows={3} />}
      {items.data && items.data.items.length === 0 && <Empty>{words ? t("No product found. Check the spelling, or scan the barcode.") : t("No products in this group.")}</Empty>}
      <div className="till-grid">
        {items.data?.items.map((item) => {
          const count = inSale(item.variant_id)
          const out = item.available !== null && item.available !== undefined && item.available <= 0
          return (
            <button key={item.variant_id} type="button" className="till-tile" disabled={out && !unknown} onClick={() => pick(item)} data-variant={item.variant_id}>
              {item.thumbnail && (
                <span className="till-photo">
                  <img src={item.thumbnail} alt="" loading="lazy" />
                </span>
              )}
              <span className="till-name">{named(item)}</span>
              <span className="till-price">
                {takaShown(item.price_paisa)}
                {item.was_paisa && <s className="ml-1 text-(--tx3)">{takaShown(item.was_paisa)}</s>}
              </span>
              <span className="flex flex-wrap items-center gap-1">
                {item.available === null || item.available === undefined ? <Badge>{t("Not counted")}</Badge> : out ? <Badge tone="bad">{t("Out of stock")}</Badge> : item.available <= 5 ? <Badge tone="warn">{t("Only {n} left", { n: item.available })}</Badge> : <Badge tone="good">{t("{n} in stock", { n: item.available })}</Badge>}
                {count > 0 && <Badge tone="good">×{num(count)}</Badge>}
              </span>
            </button>
          )
        })}
      </div>
      {items.data?.more && <p className="soft">{t("Showing the first 8 products. Type more of the name to narrow the list.")}</p>}
      {!words && tab !== "recent" && items.data?.count != null && <Pager offset={offset} limit={40} count={items.data.count} onOffset={setOffset} />}
    </>
  )
}

function Bag(props: {
  lines: Line[]
  pieces: number
  total: number
  taxAmount: number
  tax?: Day["tax"]
  onQuantity: (variant: string, quantity: number) => void
  onOff: (variant: string, off: number) => void
  onPay: () => void
  onHold: () => void
  onCancel: () => void
  /** Off for the typed list: the lines are in the list itself. */
  showLines: boolean
  heldList: ReactNode
}) {
  const { lines } = props
  const last = lines.at(-1)
  // one more of a product: its line comes into view (a held sale taken back changes many at once: it stays at the top)
  const list = useRef<HTMLDivElement>(null)
  const had = useRef(new Map<string, number>())
  useEffect(() => {
    const more = lines.filter((l) => l.quantity > (had.current.get(l.item.variant_id) ?? 0))
    had.current = new Map(lines.map((l) => [l.item.variant_id, l.quantity]))
    if (more.length === 1) list.current?.querySelector(`[data-line="${more[0]!.item.variant_id}"]`)?.scrollIntoView({ block: "nearest" })
  }, [lines])
  useKey("+", () => last && props.onQuantity(last.item.variant_id, last.quantity + 1))
  useKey("=", () => last && props.onQuantity(last.item.variant_id, last.quantity + 1))
  useKey("-", () => last && props.onQuantity(last.item.variant_id, last.quantity - 1))
  return (
    <div className="card till-bag">
      <h2 className="m-0!">{t("Sale")}</h2>
      {lines.length === 0 && <Empty>{props.showLines ? t("No items yet. Tap a product or scan a barcode.") : t("No items yet.")}</Empty>}
      {/* a long sale scrolls here; the total and Take payment stay in view below it */}
      {props.showLines && (
        <div ref={list} className="till-lines">
          {lines.map((line) => (
            <BagLine key={line.item.variant_id} line={line} onQuantity={props.onQuantity} onOff={props.onOff} />
          ))}
        </div>
      )}
      {lines.length > 0 && (
        <div className="till-bag-foot">
          <div className="till-total">
            <span>
              {t.count(props.pieces, "{n} piece", "{n} pieces")}
              {props.tax?.on && props.taxAmount > 0 && <span className="block text-[12px] text-(--tx3)">{props.tax.included ? t("includes {tax} {amount}", { tax: props.tax.name, amount: takaShown(props.taxAmount) }) : t("+ {tax} {amount}", { tax: props.tax.name, amount: takaShown(props.taxAmount) })}</span>}
            </span>
            <strong>{takaShown(props.total)}</strong>
          </div>
          <button type="button" className="w-full" onClick={props.onPay}>
            <Wallet size={16} aria-hidden /> {t("Take payment")} <Key>Enter</Key>
          </button>
          <div className="mt-2 flex gap-2">
            <button type="button" className="quiet flex-1" onClick={props.onHold}>
              <Pause size={15} aria-hidden /> {t("Hold this sale")}
            </button>
            <button type="button" className="quiet flex-1" onClick={props.onCancel}>
              <X size={15} aria-hidden /> {t("Cancel this sale")}
            </button>
          </div>
        </div>
      )}
      {props.heldList}
    </div>
  )
}

function Held({ held, onTakeBack, onThrow }: { held: Schemas["CounterHeld"][]; onTakeBack: (held: Schemas["CounterHeld"]) => void; onThrow: (id: string) => void }) {
  if (!held.length) return null
  return (
    <div className="till-held mt-3 border-t border-(--bd) pt-2">
      <div className="text-[12px] font-semibold text-(--tx3) uppercase">{t("On hold")}</div>
      {held.map((h) => {
        const count = h.lines.reduce((n, l) => n + l.quantity, 0)
        return (
          <div key={h.id} className="flex items-center gap-2 py-1.5">
            <span className="min-w-0 flex-1 text-[13px]">
              <span className="block">
                {h.total_paisa != null && <strong className="mr-1 tabular-nums">{takaShown(h.total_paisa)}</strong>}
                {t.count(count, "{n} piece", "{n} pieces")}
              </span>
              <span className="block text-(--tx3)">
                {time(h.created_at)} · {h.created_by}
              </span>
            </span>
            <button type="button" className="quiet" onClick={() => onTakeBack(h)}>
              {t("Take back")}
            </button>
            <button type="button" className="quiet px-2!" aria-label={t("Throw this held sale away")} onClick={() => onThrow(h.id)}>
              <Trash2 size={15} aria-hidden />
            </button>
          </div>
        )
      })}
    </div>
  )
}

function BagLine({ line, onQuantity, onOff }: { line: Line; onQuantity: (variant: string, quantity: number) => void; onOff: (variant: string, off: number) => void }) {
  const [editing, setEditing] = useState(false)
  const [typed, setTyped] = useState(line.off ? paisaToTaka(line.off) : "")
  const id = line.item.variant_id
  const whole = line.item.price_paisa * line.quantity
  const max = line.item.available
  return (
    <div className="till-line" data-line={id}>
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 font-medium">{named(line.item)}</span>
        <strong className="tabular-nums">{takaShown(whole - line.off)}</strong>
      </div>
      <div className="mt-1 flex items-center gap-2">
        <div className="min-w-0 flex-1 text-[12.5px] text-(--tx3)">
          {num(line.quantity)} × {takaShown(line.item.price_paisa)}
          {line.off > 0 && <span className="text-(--good)"> · −{takaShown(line.off)}</span>}
          {max !== null && max !== undefined && line.quantity >= max && <span className="text-(--warn)"> · {t("all {n} in stock", { n: max })}</span>}
          <button type="button" className="till-line-off" aria-expanded={editing} title={t("Discount on this line")} onClick={() => setEditing(!editing)}>
            {t("Discount")}
          </button>
        </div>
        <div className="till-steps">
          <button type="button" className="quiet" aria-label={line.quantity === 1 ? t("Remove") : t("One less")} onClick={() => onQuantity(id, line.quantity - 1)}>
            {line.quantity === 1 ? <Trash2 size={17} aria-hidden /> : <Minus size={17} aria-hidden />}
          </button>
          <QuantityBox line={line} onQuantity={onQuantity} />
          <button type="button" className="quiet" aria-label={t("One more")} disabled={max !== null && max !== undefined && line.quantity >= max} onClick={() => onQuantity(id, line.quantity + 1)}>
            <Plus size={17} aria-hidden />
          </button>
        </div>
      </div>
      {editing && (
        <form
          className="mt-1 flex gap-1"
          onSubmit={(e) => {
            e.preventDefault()
            const paisa = typed.trim() ? takaToPaisa(typed) : 0
            if (paisa === null || paisa % 100 !== 0 || paisa > whole) return toast(t("Whole taka, and not more than the line"), true)
            onOff(id, paisa)
            setEditing(false)
          }}
        >
          <input aria-label={t("Discount on this line, taka")} inputMode="numeric" className="min-h-10! w-28!" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
          <button type="submit" className="quiet">
            {t("Set")}
          </button>
        </form>
      )}
    </div>
  )
}

function Pay({ lines, day, onBack, onSold, saving, open }: { lines: Line[]; day: Day; onBack: () => void; onSold: (sale: Sale) => void; /** True from sending the sale until its answer. */ saving: RefObject<boolean>; /** Set when it stays open beside the list being typed (the one-screen till). */ open?: { onHold: () => void; onCancel: () => void } }) {
  const [discount, setDiscount] = useState("")
  const [method, setMethod] = useState<Method>("cash")
  const [received, setReceived] = useState("")
  const [rest, setRest] = useState<Exclude<Method, "cash"> | "">("")
  const [trx, setTrx] = useState("")
  const [phone, setPhone] = useState("")
  const [name, setName] = useState("")
  const action = useAction()
  const key = useRef<{ body: string; key: string } | null>(null)
  const limit = day.discount_max ?? null

  const [usePoints, setUsePoints] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const bill = discount.trim() ? takaToPaisa(discount) : 0
  const lineOff = lines.reduce((n, l) => n + l.off, 0)
  const priced = lines.map((l) => ({ price: l.item.price_paisa, quantity: l.quantity, rate: l.item.tax_rate_bp, off: l.off }))
  const before = preview(priced, bill ?? 0, day.tax)
  const phoneOk = phoneValid(phone)
  const customer = useLoad(() => (phoneOk ? get<Schemas["CounterCustomer"]>(`/admin/counter/customer?phone=${phone}`) : Promise.resolve(null)), [phone, phoneOk])
  // loyalty points: only while the programme is on (the lookup says so); the server checks them again
  const loyalty = phoneOk ? (customer.data?.loyalty ?? null) : null
  const usable = loyalty ? pointsUsable(loyalty, before.payable) : 0
  const points = usePoints ? usable : 0
  const pointsPaisa = loyalty ? points * loyalty.point_taka * 100 : 0
  const sums = points ? preview(priced, (bill ?? 0) + pointsPaisa, day.tax) : before
  const most = mostOff(sums.items, limit)
  const discountWrong = bill === null || bill % 100 !== 0 ? t("Whole taka, please.") : bill + lineOff > most ? (limit === null ? t("Not more than {amount}.", { amount: takaShown(sums.items) }) : t("This login can give up to {percent}% ({amount}). Ask the owner for more.", { percent: limit, amount: takaShown(most) })) : ""
  const payable = sums.payable
  const got = method === "cash" && received.trim() ? takaToPaisa(received) : null
  const short = method === "cash" && got !== null && got < payable ? payable - got : 0
  const change = method === "cash" && got !== null && got > payable ? got - payable : 0
  const usesBkash = method === "bkash" || (short > 0 && rest === "bkash")
  const usesDue = method === "due" || (short > 0 && rest === "due")

  const blocked = !lines.length || action.busy || !!discountWrong || (short > 0 && !rest) || (usesBkash && !trxValid(trx)) || (phone !== "" && !phoneOk) || (usesDue && !phoneOk) || (method === "cash" && received.trim() !== "" && got === null)

  useKey("F7", () => setMethod("cash"))
  useKey("F8", () => setMethod("bkash"))
  useKey("F9", () => setMethod("card"))
  useKey("Escape", () => (open ? tillScanBox()?.focus() : onBack()))
  // F2 is "next step" everywhere on the till: here it confirms the payment, as Enter does
  useKey("F2", () => void sell())
  // a barcode scanned while paying must not land in the cash box
  // beside a list still being typed, the code goes on to the list's box; else the sale has to be finished first
  const scanning = useScanGuard(
    form,
    (code) => {
      const box = tillScanBox()
      if (open && box) return deliverTo(box, code)
      play("error")
      toast(t("Finish this sale first"), true)
    },
    !!open,
  )

  const sell = async (exact?: boolean) => {
    if (blocked || scanning.blocked()) return
    const body = {
      items: lines.map((l) => ({ variant_id: l.item.variant_id, quantity: l.quantity, off_paisa: l.off })),
      payment: method,
      also: short > 0 && rest ? { method: rest, amount_paisa: short } : null,
      discount_paisa: bill ?? 0,
      phone: phone || null,
      name: name.trim() || null,
      bkash_trx: usesBkash ? trx : null,
      received_paisa: method === "cash" ? (exact ? payable : got) : null,
      points,
    }
    // one key for one sale as it is now: pressing again sends the same sale, never a second one (spec/03 R-S2)
    const text = JSON.stringify(body)
    if (key.current?.body !== text) key.current = { body: text, key: newKey() }
    saving.current = true
    const ok = await action
      .run(async () => {
        const sold = await post<Schemas["CounterSold"]>("/admin/counter/sales", { ...body, key: key.current!.key })
        key.current = null
        if (!sold.created) toast(t("This sale was already saved: here it is again."))
        onSold(sold.sale)
      })
      .finally(() => (saving.current = false))
    if (!ok) play("error")
  }

  return (
    <form
      ref={form}
      className="card till-pay"
      onSubmit={(e) => {
        e.preventDefault()
        void sell()
      }}
    >
      <div className="flex items-baseline justify-between">
        <h2 className="m-0!">{t("To pay")}</h2>
        <span className="text-right">
          {sums.saving > 0 && <s className="mr-2 text-(--tx3)">{takaShown(payable + sums.saving)}</s>}
          <strong className="text-[26px] tabular-nums">{takaShown(payable)}</strong>
          {day.tax.on && sums.tax > 0 && <span className="block text-[12px] text-(--tx3)">{day.tax.included ? t("includes {tax} {amount}", { tax: day.tax.name, amount: takaShown(sums.tax) }) : t("with {tax} {amount}", { tax: day.tax.name, amount: takaShown(sums.tax) })}</span>}
        </span>
      </div>

      <div role="radiogroup" aria-label={t("How they pay")} className="till-methods">
        {METHODS.map((m) => (
          <button key={m.key} type="button" role="radio" aria-checked={method === m.key} className={cn("pay-choice", m.tone, method === m.key && "chosen")} onClick={() => setMethod(m.key)}>
            <m.icon size={17} aria-hidden /> {t(m.label)} {m.key2 && <Key>{m.key2}</Key>}
          </button>
        ))}
      </div>

      {method === "cash" && (
        <>
          {received === "" && (
            <button type="button" className="w-full lg:hidden" disabled={blocked} onClick={() => sell(true)}>
              {t("Exact {amount} · done", { amount: takaShown(payable) })}
            </button>
          )}
          <label className="field">
            <span>{t("Cash received (taka)")}</span>
            <input inputMode="decimal" value={received} onChange={(e) => setReceived(e.target.value)} autoFocus={!open && window.matchMedia?.("(pointer: fine)").matches} />
          </label>
          <div className="flex flex-wrap gap-1">
            {quickCash(payable).map((amount) => (
              <button key={amount} type="button" className="quiet" onClick={() => setReceived(paisaToTaka(amount))}>
                {takaShown(amount)}
              </button>
            ))}
          </div>
          {change > 0 && <p className="till-change">{t("Change to give {amount}", { amount: takaShown(change) })}</p>}
          {short > 0 && (
            <>
              <p className="text-(--warn)">{t("Still to pay {amount}. The rest by:", { amount: takaShown(short) })}</p>
              <div className="till-rest">
                {(["bkash", "card", "due"] as const).map((m) => (
                  <button key={m} type="button" aria-pressed={rest === m} className={cn("pay-choice", rest === m && "chosen")} onClick={() => setRest(m)}>
                    {t(LABEL[m] ?? m)}
                  </button>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {usesBkash && (
        <label className="field">
          <span>{t("bKash transaction ID")}</span>
          <input value={trx} onChange={(e) => setTrx(trxTyped(e.target.value))} placeholder={t("8 to 12 letters and digits")} aria-invalid={trx !== "" && !trxValid(trx)} />
          <span className="soft">{t("Each ID can pay for one sale only.")}</span>
        </label>
      )}
      {method === "card" && <p className="soft">{t("Check the card payment of {amount} has gone through before you confirm.", { amount: takaShown(payable) })}</p>}
      {method === "due" && <p className="soft">{t("No money now: the whole {amount} goes on credit under the customer's number below. Collect it later from Dues.", { amount: takaShown(payable) })}</p>}

      <div className="till-extras">
      <label className="field">
        <span>{t("Discount on the whole sale (taka, optional)")}</span>
        <div className="flex gap-1">
          <input inputMode="numeric" className="min-w-0 flex-1" value={discount} onChange={(e) => setDiscount(e.target.value)} aria-invalid={!!discountWrong} />
          {[5, 10]
            .filter((p) => limit === null || p <= limit)
            .map((p) => (
              <button key={p} type="button" className="quiet" onClick={() => setDiscount(paisaToTaka(Math.max(0, Math.floor((sums.items * p) / 10_000) * 100 - lineOff)))}>
                {num(p)}%
              </button>
            ))}
          {discount && (
            <button type="button" className="quiet" onClick={() => setDiscount("")}>
              {t("Remove")}
            </button>
          )}
        </div>
        {discountWrong && <span className="text-(--bad)">{discountWrong}</span>}
      </label>

      <label className="field">
        <span>{usesDue ? t("Customer's mobile number (needed for credit)") : t("Customer's mobile number (optional)")}</span>
        <input
          inputMode="numeric"
          value={phone}
          onChange={(e) => {
            setPhone(phoneTyped(e.target.value))
            setUsePoints(false)
          }}
          aria-invalid={phone !== "" && !phoneOk}
        />
        {phone !== "" && (
        <span className="soft">
          {!phoneOk
              ? t("A mobile number has 11 digits and starts with 01.")
              : customer.data
                ? [
                    loyalty && loyalty.points > 0 && usable === 0 && t("{n} points (usable from {min})", { n: loyalty.points, min: loyalty.min_redeem }),
                    customer.data.sales + customer.data.orders > 0
                      ? customer.data.name
                        ? t("Returning customer: {name} · {sales} at the counter, {orders} online", { name: customer.data.name, sales: customer.data.sales, orders: customer.data.orders })
                        : t("Returning customer · {sales} at the counter, {orders} online", { sales: customer.data.sales, orders: customer.data.orders })
                      : t("New customer. This sale will be saved under this number."),
                    customer.data.due_paisa > 0 && t("already owes {amount}", { amount: takaShown(customer.data.due_paisa) }),
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : t("Looking the number up…")}
        </span>
        )}
      </label>
      </div>
      {loyalty && usable > 0 && (
        <button type="button" className={cn("pay-choice till-points w-full", usePoints && "chosen")} aria-pressed={usePoints} onClick={() => setUsePoints(!usePoints)}>
          <Gift size={17} aria-hidden />
          {usePoints ? t("Using {n} points: {amount} off · tap to undo", { n: usable, amount: takaShown(usable * loyalty.point_taka * 100) }) : t("Use {n} points: {amount} off", { n: usable, amount: takaShown(usable * loyalty.point_taka * 100) })}
        </button>
      )}
      {phoneOk && (
        <label className="field">
          <span>{t("Name (optional)")}</span>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder={customer.data?.name ?? ""} />
        </label>
      )}

      <Problem text={action.error} />
      <div className="till-pay-actions">
        {open ? (
          <>
            <button type="button" className="quiet px-3!" disabled={!lines.length} aria-label={t("Hold this sale")} title={t("Hold this sale")} onClick={open.onHold}>
              <Pause size={17} aria-hidden />
            </button>
            <button type="button" className="quiet px-3!" disabled={!lines.length} aria-label={t("Cancel this sale")} title={t("Cancel this sale")} onClick={open.onCancel}>
              <X size={17} aria-hidden />
            </button>
          </>
        ) : (
          <button type="button" className="quiet" onClick={onBack}>
            {t("Back")} <Key>Esc</Key>
          </button>
        )}
        <button type="submit" className="till-confirm" disabled={blocked}>
          {action.busy ? t("Saving the sale…") : t("Confirm payment")} <Key>{open ? "F2" : "Enter"}</Key>
        </button>
      </div>
    </form>
  )
}

/** Where the serial scanner's code goes while paying, when no box has the cursor: it only says to finish first. */
function PayScanBox() {
  return (
    <form
      className="sr-only"
      onSubmit={(e) => {
        e.preventDefault()
        const box = e.currentTarget.elements.namedItem("scan")
        if (box instanceof HTMLInputElement) (box.value = "", box.blur())
        play("error")
        toast(t("Finish this sale first"), true)
      }}
    >
      <input name="scan" data-scan tabIndex={-1} aria-label={t("Scanner")} />
    </form>
  )
}

/** While paying, a barcode scanner must not type into the cash box or press Confirm. A serial scanner fills a box all
 * at once (an event no person makes); a keyboard-mode scanner types six or more keys within moments and presses
 * Enter. Either way the box gets back what it had, nothing is confirmed, and `onScan` tells the cashier. */
function useScanGuard(form: RefObject<HTMLFormElement | null>, onScan: (code: string) => void, /** Only keys typed into the payment's own boxes: others belong to the list. */ onlyInside = false) {
  const until = useRef(0)
  const latest = useRef(onScan)
  latest.current = onScan
  useEffect(() => {
    const had = new WeakMap<HTMLInputElement, string>()
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set
    let times: number[] = []
    let typed = ""
    let start: { box: HTMLInputElement; value: string } | null = null
    let putting = false
    const ours = (target: EventTarget | null): target is HTMLInputElement => target instanceof HTMLInputElement && !!form.current?.contains(target)
    const caught = (code = "") => {
      until.current = Date.now() + 800
      latest.current(code)
    }
    const focus = (event: FocusEvent) => ours(event.target) && had.set(event.target, event.target.value)
    const input = (event: Event) => {
      if (putting || !ours(event.target)) return
      const box = event.target
      if (event.isTrusted) return void had.set(box, box.value)
      // the serial scanner: React never sees it, and the box shows what it had
      event.stopImmediatePropagation()
      box.value = had.get(box) ?? ""
      caught()
    }
    const key = (event: KeyboardEvent) => {
      if ((event.target as Element | null)?.closest?.("dialog")) return
      if (onlyInside && !ours(event.target)) return void (times = [])
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
        const last = times.at(-1)
        if (last === undefined || event.timeStamp - last > 40) {
          times = []
          typed = ""
          start = ours(event.target) ? { box: event.target, value: event.target.value } : null
        }
        times.push(event.timeStamp)
        typed += event.key
        return
      }
      if (event.key !== "Enter") return
      const burst = scanBurst(times)
      times = []
      if (!burst) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (start) {
        putting = true
        value?.call(start.box, start.value)
        start.box.dispatchEvent(new Event("input", { bubbles: true }))
        putting = false
      }
      start = null
      caught(typed)
    }
    window.addEventListener("focusin", focus, true)
    window.addEventListener("input", input, true)
    window.addEventListener("keydown", key, true)
    return () => {
      window.removeEventListener("focusin", focus, true)
      window.removeEventListener("input", input, true)
      window.removeEventListener("keydown", key, true)
    }
  }, [form, onlyInside])
  return { blocked: () => Date.now() < until.current }
}


function Done({ sale, onNext, onUndo }: { sale: Sale; onNext: () => void; onUndo: () => void }) {
  const next = useRef<HTMLButtonElement>(null)
  useEffect(() => next.current?.focus(), [])
  useKey("p", () => openReceipt(sale.id))
  return (
    <div className="card till-done" role="status">
      <h2 className="m-0!">{t("Sale complete")}</h2>
      <p className="m-0!">
        {t.node("Receipt {receipt}", { receipt: <strong>{sale.receipt}</strong> })} · {takaShown(sale.total_paisa)} · {partsText(sale)}
        {sale.discount_paisa > sale.points_paisa &&
          ` · ${t("{amount} discount", { amount: takaShown(sale.items_paisa + (sale.tax_included ? 0 : sale.tax_paisa) - sale.total_paisa - sale.points_paisa) })}`}
        {sale.points_used > 0 && ` · ${t("{n} points used: {amount} off", { n: sale.points_used, amount: takaShown(sale.points_paisa) })}`}
      </p>
      {sale.bkash_trx && <p className="soft m-0!">TrxID {sale.bkash_trx}</p>}
      {sale.change_paisa > 0 && <p className="till-change">{t("Change to give {amount}", { amount: takaShown(sale.change_paisa) })}</p>}
      <div className="mt-3 grid gap-2">
        <button ref={next} type="button" onClick={onNext}>
          {t("Next customer")} <Key>Enter</Key>
        </button>
        <button type="button" className="quiet" onClick={() => openReceipt(sale.id)}>
          <Printer size={16} aria-hidden /> {t("Print receipt")} <Key>P</Key>
        </button>
        <button type="button" className="quiet" onClick={onUndo}>
          <Undo2 size={16} aria-hidden /> {t("Made a mistake? Undo this sale")}
        </button>
      </div>
    </div>
  )
}

function TodaysSales({ day, owner, onReturn, onChanged, onEarlier }: { day: Day; owner: boolean; onReturn: (code: string) => void; onChanged: () => void; onEarlier: (event: { preventDefault: () => void }) => Promise<void> }) {
  const [fixing, setFixing] = useState<Sale | null>(null)
  if (!day.recent.length) return null
  return (
    <section className="mt-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2>{t("Today's counter sales")}</h2>
        {owner && (
          <a className="font-semibold text-(--acc)" href="#/counter-sales" onClick={(e) => void onEarlier(e)}>
            {t("See earlier sales")}
          </a>
        )}
      </div>
      <div className="card table-card">
        <div className="thead till-sales-grid" aria-hidden>
          <span>{t("Receipt")}</span>
          <span>{t("Time")}</span>
          <span>{t("Paid by")}</span>
          <span className="num">{t("Total")}</span>
          <span />
        </div>
        {day.recent.map((sale) => {
          const one = (["cash", "bkash", "card", "due"] as const).filter((m) => sale.parts[`${m}_paisa`] > 0)
          const fixable = owner && one.length === 1 && one[0] !== "due"
          return (
            <div key={sale.id} className="trow till-sales-grid">
              <span className="min-w-0">
                <strong>{sale.receipt}</strong>
                <span className="block truncate text-[13px] text-(--tx3)">{[sale.bkash_trx && `TrxID ${sale.bkash_trx}`, sale.phone, sale.refunded_paisa + sale.returned_due_paisa > 0 && t("returned {amount}", { amount: takaShown(sale.refunded_paisa + sale.returned_due_paisa) })].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="only-wide text-(--tx2)">{time(sale.created_at)}</span>
              <span className="only-wide">
                <Badge tone={sale.parts.due_paisa > 0 ? "warn" : "plain"}>{partsText(sale) || t(LABEL[sale.payment] ?? sale.payment)}</Badge>
                {fixable && (
                  <button type="button" className="quiet ml-1 px-2!" aria-label={t("Change how {receipt} was paid", { receipt: sale.receipt })} onClick={() => setFixing(sale)}>
                    <Pencil size={14} aria-hidden />
                  </button>
                )}
              </span>
              <strong className="num">{takaShown(sale.total_paisa)}</strong>
              <span className="flex justify-end gap-1">
                <button type="button" className="quiet px-2!" aria-label={t("Return on {receipt}", { receipt: sale.receipt })} onClick={() => onReturn(sale.receipt)}>
                  <RotateCcw size={15} aria-hidden />
                </button>
                <button type="button" className="quiet px-2!" aria-label={t("Print the receipt of {receipt}", { receipt: sale.receipt })} onClick={() => openReceipt(sale.id)}>
                  <Receipt size={15} aria-hidden />
                </button>
              </span>
            </div>
          )
        })}
      </div>
      {fixing && <FixPayment sale={fixing} onClose={() => setFixing(null)} onDone={onChanged} />}
    </section>
  )
}

function FixPayment({ sale, onClose, onDone }: { sale: Sale; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<Exclude<Method, "due">>(sale.payment === "due" ? "cash" : (sale.payment as Exclude<Method, "due">))
  const [trx, setTrx] = useState(sale.bkash_trx ?? "")
  const action = useAction()
  const save = (e: FormEvent) => {
    e.preventDefault()
    void action.run(async () => {
      await post(`/admin/counter/sales/${sale.id}/payment`, { payment: method, bkash_trx: method === "bkash" ? trx : null })
      toast(t("{receipt} is now {method}", { receipt: sale.receipt, method: t(LABEL[method] ?? method) }))
      onDone()
      onClose()
    })
  }
  return (
    <Drawer title={t("How {receipt} was paid", { receipt: sale.receipt })} sub={takaShown(sale.total_paisa)} onClose={onClose}>
      <form onSubmit={save}>
        <div role="radiogroup" aria-label={t("Paid by")} className="till-methods">
          {(["cash", "bkash", "card"] as const).map((m) => (
            <button key={m} type="button" role="radio" aria-checked={method === m} className={cn("pay-choice", method === m && "chosen")} onClick={() => setMethod(m)}>
              {t(LABEL[m] ?? m)}
            </button>
          ))}
        </div>
        {method === "bkash" && (
          <label className="field">
            <span>{t("bKash transaction ID")}</span>
            <input value={trx} onChange={(e) => setTrx(trxTyped(e.target.value))} />
          </label>
        )}
        <Problem text={action.error} />
        <button type="submit" disabled={action.busy || (method === "bkash" && !trxValid(trx))}>
          {t("Save")}
        </button>
      </form>
    </Drawer>
  )
}

function ReturnDrawer({ code, onClose, onDone }: { code: string; onClose: () => void; onDone: () => void }) {
  const [typed, setTyped] = useState(code)
  const [asked, setAsked] = useState(code)
  const found = useLoad(() => (asked ? get<Sale>(`/admin/counter/returns?code=${encodeURIComponent(asked)}`) : Promise.resolve(null)), [asked])
  const sale = found.data
  const [picked, setPicked] = useState<Record<string, number>>({})
  const [by, setBy] = useState<Method | "">("")
  const [key] = useState(newKey)
  const action = useAction()
  const paidBy = (sale?.payment ?? "cash") as Method
  const refundBy: Method = by || (paidBy === "due" ? "cash" : paidBy)
  const amount = sale ? sale.items.reduce((sum, item) => sum + Math.min(picked[item.id] ?? 0, item.returnable) * item.unit_refund_paisa, 0) : 0
  // what is still owed comes off first, the rest goes back as money (the server does the same)
  const offDue = Math.min(amount, sale?.due_left_paisa ?? 0)
  const money = amount - offDue
  const count = Object.values(picked).reduce((a, b) => a + b, 0)

  const confirm = () =>
    action.run(async () => {
      if (!sale) return
      const done = await post<Schemas["CounterReturned2"]>("/admin/counter/returns", {
        key,
        sale_id: sale.id,
        refund_by: refundBy,
        items: Object.entries(picked)
          .filter(([, q]) => q > 0)
          .map(([item_id, quantity]) => ({ item_id, quantity })),
      })
      const parts = [done.off_due_paisa > 0 && t("{amount} taken off what they owe", { amount: takaShown(done.off_due_paisa) }), done.given_back_paisa > 0 && t("give back {amount} by {method}", { amount: takaShown(done.given_back_paisa), method: t(LABEL[done.refund_by] ?? done.refund_by) })].filter(Boolean).join("; ")
      toast(t("{what}. Return saved on {receipt}; the items are back in stock.", { what: parts || t("Nothing to give back"), receipt: sale.receipt }))
      onDone()
      onClose()
    })

  return (
    <Drawer title={t("Return at the counter")} sub={t("Scan or type the receipt number")} onClose={onClose}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          setPicked({})
          setAsked(typed.trim())
        }}
      >
        <input data-scan aria-label={t("Receipt number")} placeholder="KC-209" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
        <button type="submit" className="quiet">
          {t("Find")}
        </button>
      </form>
      {found.error && <Problem text={t("No sale found for {code}: {problem}", { code: asked, problem: found.error })} />}
      {sale && (
        <div className="mt-3">
          <p className="m-0!">
            <strong>{sale.receipt}</strong> · {dayTime(sale.created_at)} · {sale.name || sale.phone || t("Walk-in customer")}
          </p>
          <p className="soft m-0!">
            {sale.parts.due_paisa > 0 ? t("Sold for {amount} · still owes {left}", { amount: takaShown(sale.total_paisa), left: takaShown(sale.due_left_paisa) }) : t("Paid {amount}", { amount: takaShown(sale.paid_paisa) })}
            {sale.refunded_paisa > 0 && ` · ${t("already refunded {amount}", { amount: takaShown(sale.refunded_paisa) })}`}
          </p>
          {sale.items.every((i) => i.returnable === 0) && <p className="font-medium">{t("Everything on this sale has already been returned.")}</p>}
          {sale.items.map((item) => (
            <div key={item.id} className="till-line">
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{named(item)}</div>
                <div className="text-[12.5px] text-(--tx3)">
                  {item.returned > 0 ? t("{sold} sold, {back} back", { sold: item.quantity, back: item.returned }) : t("{sold} sold", { sold: item.quantity })} · {t("{amount} each back", { amount: takaShown(item.unit_refund_paisa) })}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button type="button" className="quiet px-2!" aria-label={t("One less")} disabled={!picked[item.id]} onClick={() => setPicked({ ...picked, [item.id]: (picked[item.id] ?? 0) - 1 })}>
                  <Minus size={15} aria-hidden />
                </button>
                <span className="w-7 text-center tabular-nums">{num(picked[item.id] ?? 0)}</span>
                <button type="button" className="quiet px-2!" aria-label={t("One more")} disabled={(picked[item.id] ?? 0) >= item.returnable} onClick={() => setPicked({ ...picked, [item.id]: (picked[item.id] ?? 0) + 1 })}>
                  <Plus size={15} aria-hidden />
                </button>
              </div>
            </div>
          ))}
          <div role="radiogroup" aria-label={t("Refund by")} className="till-methods mt-3">
            {(["cash", "bkash", "card"] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={refundBy === m} className={cn("pay-choice", refundBy === m && "chosen")} onClick={() => setBy(m)}>
                {t(LABEL[m] ?? m)}
              </button>
            ))}
            {sale.due_left_paisa > 0 && (
              <button type="button" role="radio" aria-checked={refundBy === "due"} disabled={money > 0} className={cn("pay-choice", refundBy === "due" && "chosen")} onClick={() => setBy("due")}>
                {t("Off what they owe")}
              </button>
            )}
          </div>
          <Problem text={action.error} />
          <button type="button" className="mt-3 w-full" disabled={!count || action.busy || (refundBy === "due" && money > 0)} onClick={() => void confirm()}>
            {t("Confirm return · {amount}", { amount: takaShown(amount) })}
          </button>
          {offDue > 0 && <p className="soft">{money > 0 ? t("{amount} comes off what they owe; give back {back}.", { amount: takaShown(offDue), back: takaShown(money) }) : t("{amount} comes off what they owe; no money goes back.", { amount: takaShown(offDue) })}</p>}
          <p className="soft">{t("The pieces go back on the shelf.")}</p>
        </div>
      )}
    </Drawer>
  )
}

function DuesDrawer({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const dues = useLoad(() => get<Schemas["CounterDues"]>("/admin/counter/dues"), [])
  const [search, setSearch] = useState("")
  const [paying, setPaying] = useState("")
  const wanted = search.trim().toLowerCase()
  const shown = (dues.data?.customers ?? []).filter((c) => !wanted || c.phone.includes(wanted) || (c.name ?? "").toLowerCase().includes(wanted))
  return (
    <Drawer title={dues.data ? t("Customers who owe · {amount}", { amount: takaShown(dues.data.total_paisa) }) : t("Customers who owe")} onClose={onClose}>
      <input type="search" aria-label={t("Number or name")} placeholder={t("Number or name")} value={search} onChange={(e) => setSearch(e.target.value)} />
      <Problem text={dues.error} />
      {!dues.data && !dues.error && <Loading rows={2} />}
      {dues.data && shown.length === 0 && <Empty>{dues.data.customers.length ? t("Nobody with that number or name owes anything.") : t("Nobody owes the shop anything.")}</Empty>}
      {shown.map((c) => (
        <div key={c.phone} className="border-t border-(--bd) py-2.5 first:border-t-0">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <strong className="block truncate">{c.name ? `${c.name} · ${c.phone}` : c.phone}</strong>
              <span className="block truncate text-[13px] text-(--tx3)">{c.sales.map((s) => `KC-${s.number} ${takaShown(s.left_paisa)}`).join(" · ")}</span>
            </div>
            <strong className="tabular-nums">{takaShown(c.owed_paisa)}</strong>
            {paying !== c.phone && (
              <button type="button" className="quiet" onClick={() => setPaying(c.phone)}>
                {t("Take payment")}
              </button>
            )}
          </div>
          {paying === c.phone && (
            <Collect
              debtor={c}
              onClose={() => setPaying("")}
              onDone={() => {
                setPaying("")
                dues.again()
                onDone()
              }}
            />
          )}
        </div>
      ))}
    </Drawer>
  )
}

function Collect({ debtor, onClose, onDone }: { debtor: Schemas["CounterDebtor"]; onClose: () => void; onDone: () => void }) {
  const [typed, setTyped] = useState(paisaToTaka(debtor.owed_paisa))
  const [method, setMethod] = useState<"cash" | "bkash" | "card">("cash")
  const [key] = useState(newKey)
  const action = useAction()
  const amount = takaToPaisa(typed)
  const wrong = amount === null || amount <= 0 || amount > debtor.owed_paisa
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (wrong) return
    void action.run(async () => {
      const got = await post<Schemas["CounterDueCollected"]>("/admin/counter/dues", { key, phone: debtor.phone, amount_paisa: amount, method })
      toast(`${t("{amount} received.", { amount: takaShown(got.collected_paisa) })} ${got.still_owed_paisa > 0 ? t("Still owes {amount}.", { amount: takaShown(got.still_owed_paisa) }) : t("Nothing more is owed.")}`)
      onDone()
    })
  }
  return (
    <form className="mt-2 grid gap-2" onSubmit={save} onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), onClose())}>
      <input aria-label={t("Amount, taka")} inputMode="decimal" value={typed} onChange={(e) => setTyped(e.target.value)} aria-invalid={wrong} autoFocus />
      {wrong && <span className="text-(--bad)">{t("Between ৳1 and {amount}", { amount: takaShown(debtor.owed_paisa) })}</span>}
      <div className="till-methods">
        {(["cash", "bkash", "card"] as const).map((m) => (
          <button key={m} type="button" className={cn("pay-choice", method === m && "chosen")} aria-pressed={method === m} onClick={() => setMethod(m)}>
            {t(LABEL[m] ?? m)}
          </button>
        ))}
      </div>
      <Problem text={action.error} />
      <div className="flex gap-2">
        <button type="submit" disabled={wrong || action.busy}>
          {t("Save")}
        </button>
        <button type="button" className="quiet" onClick={onClose}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  )
}

function Row({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className={cn("flex justify-between border-t border-(--bd) py-1.5 first:border-t-0", strong && "font-semibold")}>
      <span>{label}</span>
      <span className="tabular-nums">{children}</span>
    </div>
  )
}

const verdict = (difference: number) => (difference === 0 ? t("matched") : difference < 0 ? t("{amount} short", { amount: takaShown(-difference) }) : t("{amount} over", { amount: takaShown(difference) }))

function CloseDrawer({ owner, onClose }: { owner: boolean; onClose: () => void }) {
  const drawer = useLoad(() => get<Schemas["CounterDrawer"]>("/admin/counter/closing"), [])
  const [counted, setCounted] = useState("")
  const [carried, setCarried] = useState("0")
  const [note, setNote] = useState("")
  const [key] = useState(newKey)
  const [fixing, setFixing] = useState(false)
  const action = useAction()
  const d = drawer.data
  const countedPaisa = takaToPaisa(counted)
  const carriedPaisa = takaToPaisa(carried || "0")
  const whole = (p: number | null) => p !== null && p % 100 === 0
  const wrong = !whole(countedPaisa) || !whole(carriedPaisa) || (carriedPaisa ?? 0) > (countedPaisa ?? 0)
  const close = (e: FormEvent) => {
    e.preventDefault()
    if (wrong || !d) return
    void action.run(async () => {
      const done = await post<Schemas["CounterClosed"]>("/admin/counter/closing", { key, counted_paisa: countedPaisa, carried_paisa: carriedPaisa, note: note.trim() || null })
      const diff = done.closing.difference_paisa
      toast(`${t("Day closed.")} ${diff === 0 ? t("The drawer matches.") : t("The drawer is {verdict}.", { verdict: verdict(diff) })}`)
      drawer.again()
      setCounted("")
    })
  }
  return (
    <Drawer title={t("Close the day")} sub={d ? (d.last_closed_at ? t("Since the last closing, {time}", { time: dayTime(d.last_closed_at) }) : t("Since this morning")) : undefined} onClose={onClose}>
      <Problem text={drawer.error} />
      {!d && !drawer.error && <Loading rows={2} />}
      {d && (
        <>
          <div className="card">
            <Row label={t("Left in the drawer last time")}>{takaShown(d.opening_paisa)}</Row>
            <Row label={t("Cash sales ({n})", { n: d.sales })}>+{takaShown(d.cash_sales_paisa)}</Row>
            {d.cash_collected_paisa > 0 && <Row label={t("Cash from customers who owed")}>+{takaShown(d.cash_collected_paisa)}</Row>}
            <Row label={t("Cash refunds given")}>−{takaShown(d.cash_refunds_paisa)}</Row>
            <Row label={t("Should be in the drawer")} strong>
              {takaShown(d.expected_paisa)}
            </Row>
          </div>
          <form className="mt-3 grid gap-2" onSubmit={close}>
            <label className="field">
              <span>{t("Cash you counted (৳, whole taka)")}</span>
              <input inputMode="numeric" value={counted} onChange={(e) => setCounted(e.target.value)} autoFocus />
              {countedPaisa !== null && whole(countedPaisa) && <span className={countedPaisa === d.expected_paisa ? "text-(--good)" : "text-(--warn)"}>{countedPaisa === d.expected_paisa ? t("The drawer matches.") : t(countedPaisa < d.expected_paisa ? "Short by {amount}" : "Over by {amount}", { amount: takaShown(Math.abs(countedPaisa - d.expected_paisa)) })}</span>}
            </label>
            <label className="field">
              <span>{t("Leave in the drawer for tomorrow (৳)")}</span>
              <input inputMode="numeric" value={carried} onChange={(e) => setCarried(e.target.value)} />
              {countedPaisa !== null && carriedPaisa !== null && carriedPaisa <= countedPaisa && <span className="soft">{t("{amount} is taken out of the drawer.", { amount: takaShown(countedPaisa - carriedPaisa) })}</span>}
            </label>
            <label className="field">
              <span>{t("Note (optional)")}</span>
              <input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
            </label>
            <Problem text={action.error} />
            <button type="submit" disabled={wrong || action.busy}>
              {t("Close the day")}
            </button>
            <p className="soft m-0!">{d.owner_phone ? (d.sms_connected ? t("The owner gets an SMS at {phone}.", { phone: d.owner_phone }) : t("Not connected: the SMS to {phone} will not be sent now. The owner can send it later from E-mails → Send log.", { phone: d.owner_phone })) : t("No owner's phone in Settings › Shop rules, so no SMS is made.")}</p>
          </form>
          {d.history.length > 0 && (
            <>
              <h3 className="mt-4">{t("Earlier closings")}</h3>
              {d.history.map((c, i) => (
                <div key={c.id} className="border-t border-(--bd) py-2 text-[13.5px]">
                  {dayTime(c.created_at)} · {t("counted {amount}", { amount: takaShown(c.counted_paisa) })} · {verdict(c.difference_paisa)} · {c.closed_by}
                  {owner && i === 0 && !fixing && (
                    <button type="button" className="quiet ml-2" onClick={() => setFixing(true)}>
                      {t("Correct")}
                    </button>
                  )}
                  {owner && i === 0 && fixing && (
                    <CorrectClosing
                      closing={c}
                      onDone={() => {
                        setFixing(false)
                        drawer.again()
                      }}
                    />
                  )}
                </div>
              ))}
            </>
          )}
        </>
      )}
    </Drawer>
  )
}

function CorrectClosing({ closing, onDone }: { closing: Schemas["CounterClosing"]; onDone: () => void }) {
  const [counted, setCounted] = useState(paisaToTaka(closing.counted_paisa))
  const [carried, setCarried] = useState(paisaToTaka(closing.carried_paisa))
  const [note, setNote] = useState(closing.note ?? "")
  const action = useAction()
  const save = (e: FormEvent) => {
    e.preventDefault()
    void action.run(async () => {
      await post(`/admin/counter/closing/${closing.id}`, { counted_paisa: takaToPaisa(counted), carried_paisa: takaToPaisa(carried), note: note.trim() || null })
      toast(t("Closing corrected"))
      onDone()
    })
  }
  return (
    <form className="mt-2 grid gap-2" onSubmit={save}>
      <input aria-label={t("Cash counted")} inputMode="numeric" value={counted} onChange={(e) => setCounted(e.target.value)} />
      <input aria-label={t("Left in the drawer")} inputMode="numeric" value={carried} onChange={(e) => setCarried(e.target.value)} />
      <input aria-label={t("Note")} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      <Problem text={action.error} />
      <button type="submit" disabled={action.busy}>
        {t("Save the correction")}
      </button>
    </form>
  )
}
