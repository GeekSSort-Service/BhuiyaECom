// One order, made to be worked through quickly: the next step first (call, note, confirm, then straight on to the next
// order), the goods as a receipt, and at the side who it is, where it stands and what happened.

import { ArrowLeft, ArrowRight, Check, CircleDot, ClipboardCheck, Clock, Copy, ExternalLink, Hand, MessageCircle, PackageCheck, Phone, PhoneMissed, Printer, RefreshCw, ShoppingCart, Truck, Undo2, X, type LucideIcon } from "lucide-react"
import { useState, type FormEvent, type ReactNode } from "react"
import { get, ORDERS_CHANGED, post, type Schemas } from "../api"
import { Badge, Key, Loading, toast, useKey } from "../components/ui/kit"
import { cn } from "../lib/utils"
import { takaShown } from "../logic/money"
import { newKey } from "../logic/key"
import { advanceChoices, ago, CALL_RESULT, copy, historyLine, courierLine, nextToConfirm, riskLine, STATUS, statusWords, STEPS, steps, who, whatNow, withSms } from "../logic/order"
import { openPrint } from "./Print"
import { Problem, Sure, useAction, useLoad } from "../ui"
import { num, when, words } from "../lang"

const t = words("orders")

/** An order the shop typed in; website orders need no words. */
const CAME_FROM: Record<string, string> = { messenger: "From Messenger", whatsapp: "From WhatsApp", phone: "From a phone call", other: "Typed in by the shop" }

const at = (time: string) => when(time, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
const STEP_ABOUT = ["The customer ordered", "After the call", "A courier has the parcel", "Cash collected"]
const EVENT_ICON: Record<string, LucideIcon> = { pending: ShoppingCart, confirmed: ClipboardCheck, cancelled: X, booked: Truck, in_transit: Truck, delivered: PackageCheck, returned: Undo2 }

function Panel({ title, children, className }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-[16px] border border-(--bd) bg-(--card) p-4 shadow-(--shadow)", className)}>
      {title && <h2 className="mt-0! mb-3! text-[13px]! tracking-[0.06em] text-(--tx3) uppercase">{title}</h2>}
      {children}
    </section>
  )
}

/** A value with a small copy button beside it. */
function Copyable({ text, label, copied, children }: { text: string; /** What the button does. */ label: string; /** Said once it is copied. */ copied: string; children: ReactNode }) {
  return (
    <span className="ui-reset inline-flex items-center gap-1.5">
      {children}
      <button type="button" aria-label={label} title={label} className="grid! h-7 w-7 flex-none place-items-center rounded-[8px] text-(--tx3) hover:bg-(--hv)" onClick={async () => toast((await copy(text)) ? copied : t("Could not copy"), false)}>
        <Copy size={14} aria-hidden />
      </button>
    </span>
  )
}

export function OrderPage({ id }: { id: string }) {
  const { data, error, again } = useLoad(() => get<Schemas["OrderOne"]>(`/admin/orders/${id}`), [id])
  const order = data?.order
  // the order to call after this one
  const waiting = useLoad(() => get<Schemas["OrderList"]>("/admin/orders?status=pending&limit=100"), [id, order?.status])
  const next = waiting.data ? nextToConfirm(waiting.data.orders, id) : null
  useKey("n", () => {
    if (next) location.hash = `#/orders/${next}`
  })

  const back = (
    <a href="#/orders" className="inline-flex items-center gap-1.5 text-[13.5px] font-medium max-lg:hidden">
      <ArrowLeft size={15} aria-hidden /> {t("Orders")}
    </a>
  )
  if (!order) return <>{back}{error ? <Problem text={error} /> : <Loading rows={3} />}</>

  const history = riskLine(order.risk)
  const address = [order.address, order.area, order.district].filter(Boolean).join(", ")
  const tone = STATUS[order.status]?.[1] ?? ("plain" as const)
  const label = statusWords(order.status)

  return (
    <div className="order-page">
      <header className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        {back}
        <h1 className="m-0! mr-auto! flex items-center gap-2.5 max-lg:w-full">
          {t("Order #{number}", { number: String(order.number) })} <Badge tone={tone}>{label}</Badge>
        </h1>
        <span className="soft" title={at(order.created_at)}>
          {t("Placed {when}", { when: ago(order.created_at) })}
          {CAME_FROM[order.source] && ` · ${t(CAME_FROM[order.source]!)}`}
        </span>
        <details className="print-menu relative">
          <summary className="button quiet">
            <Printer size={15} aria-hidden /> {t("Print")}
          </summary>
          <div className="absolute right-0 z-10 mt-1 grid min-w-[180px] gap-1 rounded-[12px] border border-(--bd) bg-(--card) p-1.5 shadow-(--shadow)" role="group" aria-label={t("Print")}>
            {(["invoice", "slip", "label"] as const).map((doc) => (
              <button key={doc} type="button" className="quiet justify-start!" onClick={(e) => (openPrint(doc, [order.id]), e.currentTarget.closest("details")?.removeAttribute("open"))}>
                {doc === "invoice" ? t("Invoice") : doc === "slip" ? t("Packing slip") : t("Label")}
              </button>
            ))}
          </div>
        </details>
        {next && (
          <a className="button quiet" href={`#/orders/${next}`}>
            {t("Next to confirm")} <ArrowRight size={15} aria-hidden /> <Key>N</Key>
          </a>
        )}
      </header>

      <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-3">
          <NextStep order={order} next={next} onChange={again} />
          {order.status !== "pending" && order.status !== "cancelled" && <CourierStep order={order} onChange={again} />}

          <Panel title={t("Items ({n})", { n: order.items.length })}>
            {order.items.map((item, n) => (
              <div key={n} className="flex items-center gap-3 border-t border-(--bd) py-2.5 first-of-type:border-t-0 first-of-type:pt-0">
                {item.thumbnail ? <img src={item.thumbnail} alt="" className="h-12 w-12 flex-none rounded-[10px] object-cover" /> : <span className="nophoto h-12! w-12!">{t("No photo")}</span>}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold">{item.title}</div>
                  <div className="soft">{[item.variant_title !== "Default" && item.variant_title, `${num(item.quantity)} × ${takaShown(item.unit_price_paisa)}`, item.bundle && t("Bundle: {name}", { name: item.bundle }), item.sku].filter(Boolean).join(" · ")}</div>
                </div>
                <div className="font-semibold tabular-nums">{takaShown(item.unit_price_paisa * item.quantity)}</div>
              </div>
            ))}
            <dl className="m-0 mt-3 grid grid-cols-[1fr_auto] gap-y-1.5 pt-3 tabular-nums" style={{ borderTop: "1px dashed var(--bd2)" }}>
              <dt className="text-(--tx2)">{t("Items")}</dt>
              <dd className="m-0 text-right">{takaShown(order.subtotal_paisa)}</dd>
              {order.discount_paisa > 0 && (
                <>
                  <dt className="text-(--tx2)">{order.discount_code ? t("Discount (code {code})", { code: order.discount_code }) : t("Discount")}</dt>
                  <dd className="m-0 text-right text-(--good)">−{takaShown(order.discount_paisa)}</dd>
                </>
              )}
              <dt className="text-(--tx2)">{t("Delivery ({district})", { district: order.district })}</dt>
              <dd className="m-0 text-right">{order.delivery_paisa === 0 ? t("Free") : takaShown(order.delivery_paisa)}</dd>
              {order.advance && order.status !== "cancelled" && order.status !== "returned" && (
                <>
                  <dt className="text-(--tx2)">{t("Paid in advance")}</dt>
                  <dd className="m-0 text-right text-(--good)">−{takaShown(order.advance.amount_paisa)}</dd>
                </>
              )}
            </dl>
            <div className={cn("mt-3 flex items-center justify-between gap-3 rounded-[12px] px-4 py-3", order.status === "cancelled" || order.status === "returned" ? "bg-(--hv)" : "bg-(--acc2)")}>
              <span className="font-semibold">{order.status === "cancelled" || order.status === "returned" ? t("Nothing to collect") : order.paid ? t("Cash collected") : t("Collect in cash on delivery")}</span>
              <span className={cn("text-[22px] font-bold tabular-nums", (order.status === "cancelled" || order.status === "returned") && "text-(--tx3) line-through")}>{takaShown(order.status === "cancelled" || order.status === "returned" ? order.total_paisa : order.due_paisa)}</span>
            </div>
            <Advance order={order} onChange={again} />
          </Panel>
        </div>

        <aside className="grid gap-3 lg:sticky lg:top-4">
          <Panel title={t("Customer")}>
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 flex-none place-items-center rounded-full bg-(--acc2) text-[17px] font-semibold text-(--acc)" aria-hidden>
                {order.first_name.slice(0, 1).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate text-[16px] font-semibold">{who(order)}</div>
                <div className={history.tone === "bad" ? "font-semibold text-(--bad)" : history.tone === "warn" ? "font-semibold text-(--warn)" : "soft"}>{history.text}</div>
              </div>
            </div>
            {(order.status === "pending" || order.status === "confirmed") && <SteadfastHistory order={order.id} />}
            <div className="mt-3 grid gap-1.5 text-[14px]">
              <Copyable text={order.phone} label={t("Copy phone number")} copied={t("Copied the phone number")}>
                <a href={`tel:${order.phone}`} className="font-medium">
                  {order.phone}
                </a>
              </Copyable>
              <Copyable text={address} label={t("Copy address")} copied={t("Copied the address")}>
                <span>{address}</span>
              </Copyable>
              {order.email && !order.email.endsWith("@phone.invalid") && <span className="soft">{order.email}</span>}
            </div>
          </Panel>

          <Panel title={t("Progress")}>
            <ol className="m-0 list-none p-0">
              {steps(order.status).map((step, i) => (
                <li key={STEPS[i]} data-step={step} className="relative flex gap-3 pb-4 last:pb-0">
                  {i < STEPS.length - 1 && <span className={cn("absolute top-7 bottom-0 left-[13px] w-[2px]", step === "done" ? "bg-(--good)" : "bg-(--bd2)")} />}
                  <span
                    className={cn(
                      "relative grid h-7 w-7 flex-none place-items-center rounded-full border-2 border-(--bd2) bg-(--card) text-[12px] font-semibold text-(--tx3)",
                      step === "done" && "border-(--good) bg-(--good) text-white",
                      step === "now" && order.status !== "cancelled" && "border-(--acc) text-(--acc) ring-4 ring-(--acc2)",
                    )}
                  >
                    {step === "done" ? <Check size={14} aria-label={t("done")} /> : num(i + 1)}
                  </span>
                  <span className="pt-0.5">
                    <span className={cn("block text-[14px] font-medium", step === "later" && "text-(--tx3)")}>{t(STEPS[i] ?? "")}</span>
                    <span className="block text-[12px] text-(--tx3)">{i === 0 ? at(order.created_at) : t(STEP_ABOUT[i] ?? "")}</span>
                  </span>
                </li>
              ))}
            </ol>
            {order.status === "cancelled" && <p className="soft mb-0!">{t("Cancelled: it goes no further.")}</p>}
          </Panel>

          <Panel title={t("Activity")}>
            <ol className="m-0 list-none p-0">
              {[...(order.events ?? [])].reverse().map((event, n) => {
                const Icon = EVENT_ICON[event.to_status] ?? CircleDot
                const placed = event.from_status == null
                return (
                  <li key={n} className="relative flex gap-3 pb-4 last:pb-0">
                    {n < (order.events?.length ?? 0) - 1 && <span className="absolute top-8 bottom-0 left-[15px] w-px bg-(--bd2)" />}
                    <span className="relative grid h-8 w-8 flex-none place-items-center rounded-full bg-(--hv) text-(--tx2)">
                      <Icon size={15} aria-hidden />
                    </span>
                    <div className="min-w-0 pt-0.5">
                      <div className="font-medium">{placed ? t("Order placed") : statusWords(event.to_status)}</div>
                      <div className="text-[12px] text-(--tx3)" title={at(placed ? order.created_at : event.created_at)}>
                        {ago(placed ? order.created_at : event.created_at)}
                        {!placed && ` · ${event.by}`}
                      </div>
                      {!placed && event.from_status && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12px]">
                          <span className="rounded-full bg-(--hv) px-2 py-0.5">{statusWords(event.from_status)}</span>
                          <ArrowRight size={12} className="text-(--tx3)" aria-hidden />
                          <span className="rounded-full bg-(--acc2) px-2 py-0.5 font-medium">{statusWords(event.to_status)}</span>
                        </div>
                      )}
                      {event.note && <div className="mt-1.5 rounded-[8px] bg-(--hv) px-2.5 py-1.5 text-[13px]">“{event.note}”</div>}
                    </div>
                  </li>
                )
              })}
            </ol>
          </Panel>
        </aside>
      </div>
    </div>
  )
}

/** Optional: the buyer sends the delivery charge by bKash or Nagad before the parcel goes. Only the transaction ID is
 * typed; the shop works out the amount. */
function Advance({ order, onChange }: { order: Schemas["Order"]; onChange: () => void }) {
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState("bkash")
  const [trx, setTrx] = useState("")
  const [key, setKey] = useState(newKey)
  const action = useAction()
  const can = advanceChoices(order)
  const changed = (said: string) => {
    toast(said)
    setOpen(false)
    setTrx("")
    setKey(newKey())
    onChange()
  }
  const record = (event: FormEvent) => {
    event.preventDefault()
    if (!trx.trim() || action.busy) return
    void action.run(async () => {
      await post<Schemas["OrderOne"]>(`/admin/orders/${order.id}/advance`, { request_id: key, method, trx_id: trx.trim() } satisfies Schemas["OrderAdvanceTaken"])
      changed(t("Advance written down"))
    })
  }
  const remove = () =>
    action.run(async () => {
      await post<Schemas["OrderOne"]>(`/admin/orders/${order.id}/advance/return`)
      changed(t("Advance removed"))
    })

  if (order.advance) {
    const over = order.status === "cancelled" || order.status === "returned"
    return (
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[14px]">
        <span className="min-w-[200px] flex-1">
          <strong className="block">
            {t("{amount} paid in advance by {method}", { amount: takaShown(order.advance.amount_paisa), method: order.advance.method === "nagad" ? "Nagad" : "bKash" })}
          </strong>
          <span className="soft">
            {order.advance.trx_id} · {ago(order.advance.received_at)} · {order.advance.by}
          </span>
          {over && <span className="block text-(--warn)">{t("Send it back or keep it. Remove it here once it is sent back.")}</span>}
        </span>
        {can.remove && <Sure label={<><Undo2 size={15} aria-hidden /> {t("Remove")}</>} ask={t("Sent back or typed wrong? Tap again")} disabled={action.busy} onYes={remove} />}
        <Problem text={action.error} />
      </div>
    )
  }
  if (!can.take) return null
  if (!open) {
    return (
      <button type="button" className="link mt-3" onClick={() => setOpen(true)}>
        {t("Delivery charge paid in advance?")}
      </button>
    )
  }
  return (
    <form className="mt-3 flex flex-wrap items-end gap-3 rounded-[12px] bg-(--hv) p-3" onSubmit={record}>
      <label className="field">
        <span>{t("Paid by")}</span>
        <select value={method} onChange={(e) => setMethod(e.target.value)}>
          <option value="bkash">bKash</option>
          <option value="nagad">Nagad</option>
        </select>
      </label>
      <label className="field min-w-[180px] flex-1">
        <span>{t("Transaction ID")}</span>
        <input autoFocus autoComplete="off" maxLength={40} value={trx} onChange={(e) => setTrx(e.target.value)} />
      </label>
      <button type="submit" disabled={!trx.trim() || action.busy}>
        <Check size={15} aria-hidden /> {t("Record {amount} received", { amount: takaShown(order.delivery_paisa) })}
      </button>
      <button type="button" className="quiet" onClick={() => setOpen(false)}>
        {t("Close")}
      </button>
      <Problem text={action.error} />
    </form>
  )
}

/** Asked only when pressed: what Steadfast knows of this number from parcels it carried for other shops too. Nothing
 * is shown while Steadfast is not connected. */
function SteadfastHistory({ order }: { order: string }) {
  const couriers = useLoad(() => get<Schemas["CourierSettings"]>("/admin/couriers"), [])
  const [found, setFound] = useState<Schemas["CourierHistory"] | null>(null)
  const action = useAction()
  if (!couriers.data?.couriers.some((courier) => courier.courier === "steadfast" && courier.connected)) return null
  const line = found && historyLine(found)
  return (
    <div className="mt-3 text-[14px]">
      {line ? (
        <p className={cn("m-0!", line.tone === "bad" ? "font-semibold text-(--bad)" : "soft")} role="status">
          Steadfast: {line.text}
        </p>
      ) : (
        <button type="button" className="quiet" disabled={action.busy} onClick={() => action.run(async () => setFound(await get<Schemas["CourierHistory"]>(`/admin/orders/${order}/courier-history`)))}>
          <Truck size={15} aria-hidden /> {t("Check with Steadfast")}
        </button>
      )}
      <Problem text={action.error} />
    </div>
  )
}

/** What to do now. While the order is open, its buttons stay at the bottom of a phone's screen. */
function NextStep({ order, next, onChange }: { order: Schemas["Order"]; next: string | null; onChange: () => void }) {
  const [note, setNote] = useState("")
  const [done, setDone] = useState(false)
  const action = useAction()
  const open = order.status === "pending" || order.status === "confirmed"
  const decide = (what: "confirm" | "cancel") =>
    action.run(async () => {
      const result = await post<Schemas["OrderDecided"]>(`/admin/orders/${order.id}/${what}`, { note: note.trim() || null } satisfies Schemas["Decision"])
      toast(withSms(what === "confirm" ? t("#{number} confirmed", { number: String(order.number) }) : t("#{number} cancelled", { number: String(order.number) }), result.sms))
      setNote("")
      setDone(true)
      window.dispatchEvent(new Event(ORDERS_CHANGED))
      onChange()
    })
  const [callKey, setCallKey] = useState(newKey)
  const called = (outcome: "no_answer" | "call_later") =>
    action.run(async () => {
      await post<Schemas["OrderOne"]>(`/admin/orders/${order.id}/calls`, { request_id: callKey, outcome, note: note.trim() } satisfies Schemas["OrderCallDone"])
      setCallKey(newKey())
      setNote("")
      setDone(true)
      toast(t("Call written down"))
      window.dispatchEvent(new Event(ORDERS_CHANGED))
      onChange()
    })
  useKey("c", () => {
    if (order.status === "pending" && !action.busy) void decide("confirm")
  })
  const tone = order.status === "cancelled" ? "var(--bad)" : order.status === "pending" ? "var(--warn)" : "var(--good)"
  const history = riskLine(order.risk)

  return (
    <section className="rounded-[16px] border-2 p-4" style={{ borderColor: `color-mix(in srgb, ${tone} 40%, transparent)`, background: `color-mix(in srgb, ${tone} 7%, var(--card))` }}>
      <div className="text-[18px] font-semibold">{whatNow(order.status, order.first_name)}</div>
      {order.status === "pending" && order.risk.earlier === 0 && <div className="soft">{t("A new customer: check the address on the call.")}</div>}
      {order.status === "pending" && order.risk.refused > 0 && (
        <div className={cn("mt-2 rounded-[10px] bg-(--card) px-3 py-2 text-[14px] font-semibold", history.tone === "bad" ? "text-(--bad)" : "text-(--warn)")} style={history.tone === "bad" ? { background: "color-mix(in srgb, var(--bad) 10%, var(--card))" } : undefined} data-risk={order.risk.level}>
          {history.text}
          {history.tone === "bad" && <span className="block text-[13px] font-normal">{t("Ask them to confirm clearly before you send it.")}</span>}
        </div>
      )}
      {order.note && (
        <div className="mt-2 rounded-[10px] bg-(--card) px-3 py-2 text-[14px]">
          <span className="soft">{t("The customer wrote:")}</span> {order.note}
        </div>
      )}

      {order.status === "pending" && order.calls.length > 0 && (
        <ul className="mt-2 mb-0! list-none rounded-[10px] bg-(--card) px-3 py-2 text-[13.5px]" aria-label={t("Calls so far")}>
          {order.calls.map((call, i) => (
            <li key={i}>
              <strong>{t(CALL_RESULT[call.outcome] ?? call.outcome)}</strong>
              {call.note && ` · ${call.note}`}
              <span className="soft">
                {" "}
                · {ago(call.created_at)} · {call.by}
              </span>
            </li>
          ))}
        </ul>
      )}

      {done && next && (
        <a className="button mt-3 w-full" href={`#/orders/${next}`}>
          {t("Next order to confirm")} <ArrowRight size={16} aria-hidden />
        </a>
      )}

      {open && (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:flex">
            <a className="button" href={`tel:${order.phone}`}>
              <Phone size={16} aria-hidden /> {t("Call")}
            </a>
            {/* 88 is Bangladesh's country code: the stored number starts with 01 */}
            <a className="button quiet" href={`https://wa.me/88${order.phone}`} target="_blank" rel="noreferrer">
              <MessageCircle size={16} aria-hidden /> WhatsApp
            </a>
          </div>
          <textarea aria-label={t("Note from the call")} placeholder={t("Note from the call (optional): time to deliver, landmark…")} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} className="mt-3 min-h-0!" />
          <Problem text={action.error} />
          <div className="action-bar">
            {order.status === "pending" && (
              <button type="button" className="flex-1 sm:flex-none" disabled={action.busy} onClick={() => decide("confirm")}>
                <Check size={16} aria-hidden /> {t("Customer confirmed")} <Key>C</Key>
              </button>
            )}
            {order.status === "pending" && (
              <>
                <button type="button" className="quiet flex-1 sm:flex-none" disabled={action.busy} onClick={() => called("no_answer")}>
                  <PhoneMissed size={16} aria-hidden /> {t("No answer")}
                </button>
                <button type="button" className="quiet flex-1 sm:flex-none" disabled={action.busy} onClick={() => called("call_later")}>
                  <Clock size={16} aria-hidden /> {t("Call later")}
                </button>
              </>
            )}
            <span className="flex-1 sm:flex-none [&>button]:w-full">
              <Sure label={<><X size={16} aria-hidden /> {t("Cancel order")}</>} ask={t("Tap again to cancel")} disabled={action.busy} onYes={() => decide("cancel")} />
            </span>
          </div>
        </>
      )}
    </section>
  )
}

/** After confirmation: book a courier, follow the parcel, mark it delivered by hand or returned, and put a returned
 * parcel's goods back on the shelf (spec/08 §3.1). */
function CourierStep({ order, onChange }: { order: Schemas["Order"]; onChange: () => void }) {
  const couriers = useLoad(() => get<Schemas["CourierSettings"]>("/admin/couriers"), [])
  const action = useAction()
  const [riderNote, setRiderNote] = useState("")
  const [hand, setHand] = useState(false)
  const parcel = order.shipment
  const done = (text: string) => {
    toast(text)
    window.dispatchEvent(new Event(ORDERS_CHANGED))
    onChange()
  }
  const book = (courier: Schemas["CourierAccount"]) =>
    action.run(async () => {
      const result = await post<Schemas["OrderDecided"]>(`/admin/orders/${order.id}/book`, { courier: courier.courier, note: riderNote.trim() || null } satisfies Schemas["Booking"])
      const booked = result.order.shipment
      const said = t("Booked with {courier}", { courier: courier.label })
      done(withSms(`${said}${booked?.tracking_code ? ` · ${booked.tracking_code}` : ""}${booked?.placeholder ? ` ${t("(test parcel: not connected)")}` : ""}`, result.sms))
    })
  const check = () =>
    action.run(async () => {
      const found = await post<Schemas["CourierSync"]>("/admin/couriers/sync")
      toast(found.changed ? t("Status updated") : found.failed ? t("The courier did not answer") : t("No change from the courier yet"), found.failed > 0 && !found.changed)
      onChange()
    })
  const returned = () =>
    action.run(async () => {
      await post<Schemas["OrderDecided"]>(`/admin/orders/${order.id}/returned`, {} satisfies Schemas["Decision"])
      done(t("#{number} marked returned", { number: String(order.number) }))
    })
  const restock = () =>
    action.run(async () => {
      const result = await post<Schemas["OrderRestocked"]>(`/admin/orders/${order.id}/restock`)
      const back = t.count(result.pieces, "{n} piece back in stock", "{n} pieces back in stock")
      done(result.uncounted.length ? `${back} ${t("(not counted: {items})", { items: result.uncounted.join(", ") })}` : back)
    })
  const offered = couriers.data?.couriers ?? []
  const shipped = order.status === "booked" || order.status === "in_transit"
  const canHand = ["confirmed", "booked", "in_transit", "returned"].includes(order.status) && !order.restocked_at

  return (
    <Panel title={t("Courier")}>
      {order.status === "confirmed" && (
        <>
          <p className="mt-0! mb-2!">{t("Pack it, then book the courier. The cash to collect is worked out by the shop: {amount}.", { amount: takaShown(order.due_paisa) })}</p>
          <input aria-label={t("Note for the rider")} placeholder={t("Note for the rider (optional)")} maxLength={300} value={riderNote} onChange={(e) => setRiderNote(e.target.value)} />
          <div className="mt-2 flex flex-wrap gap-2">
            {offered.map((courier, n) => (
              <button key={courier.courier} type="button" className={n === 0 ? "" : "quiet"} disabled={action.busy || !courier.on} onClick={() => book(courier)}>
                <Truck size={15} aria-hidden /> {t("Book {courier}", { courier: courier.label })}
              </button>
            ))}
            <button type="button" className="quiet" onClick={() => openPrint("slip", [order.id])}>
              <Printer size={15} aria-hidden /> {t("Packing slip")}
            </button>
          </div>
          {offered.some((c) => !c.connected) && (
            <p className="soft mb-0! text-[13px]!">
              {t("Not connected: {couriers}. Booking records a test parcel only.", { couriers: offered.filter((c) => !c.connected).map((c) => t("{courier} (add {keys} on the server)", { courier: c.label, keys: c.missing.join(", ") })).join("; ") })} <a href="#/couriers">{t("Courier settings")}</a>
            </p>
          )}
        </>
      )}
      {parcel && order.status !== "confirmed" && (
        <div className="grid gap-1 text-[14px]">
          <div className="flex flex-wrap items-center gap-2">
            <strong>{courierLine(parcel)}</strong>
            {parcel.placeholder && <Badge tone="warn">{t("Test parcel: not connected")}</Badge>}
          </div>
          {parcel.tracking_code && (
            <Copyable text={parcel.tracking_code} label={t("Copy tracking code")} copied={t("Copied the tracking code")}>
              <span>{t("Tracking {code}", { code: parcel.tracking_code })}</span>
            </Copyable>
          )}
          {parcel.tracking_url && (
            <a href={parcel.tracking_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1">
              {t("Courier's tracking page")} <ExternalLink size={13} aria-hidden />
            </a>
          )}
          {parcel.checked_at && <span className="soft">{t("Checked with the courier {when}", { when: ago(parcel.checked_at) })}</span>}
        </div>
      )}
      {order.status === "delivered" && <p className="mb-0!">{t("Delivered. Cash {amount} collected.", { amount: takaShown(order.due_paisa) })}</p>}
      {order.status === "returned" && (
        <p className="mb-0!">
          {order.restocked_at ? t("The goods are back in stock.") : t("When the parcel is in your hands, add its pieces back to stock. Press it only once the goods are really here.")}
        </p>
      )}
      <Problem text={action.error || couriers.error} />
      <div className="mt-3 flex flex-wrap gap-2">
        {shipped && (
          <>
            <button type="button" className="quiet" disabled={action.busy} onClick={() => openPrint("label", [order.id])}>
              <Printer size={15} aria-hidden /> {t("Label")}
            </button>
            {!parcel?.placeholder && (
              <button type="button" className="quiet" disabled={action.busy} onClick={check}>
                <RefreshCw size={15} aria-hidden /> {t("Check status now")}
              </button>
            )}
          </>
        )}
        {order.status === "returned" && !order.restocked_at && (
          <Sure label={<><PackageCheck size={15} aria-hidden /> {t("Goods are back: add to stock")}</>} ask={t("Parcel in hand? Tap again")} disabled={action.busy} onYes={restock} />
        )}
      </div>
      {(shipped || canHand) && (
        <details className="mt-3" open={hand || undefined}>
          <summary className="cursor-pointer text-[13.5px] font-medium text-(--tx2)">{t("More options")}</summary>
          <div className="mt-2 flex flex-wrap gap-2">
            {shipped && <Sure label={<><Undo2 size={15} aria-hidden /> {t("Came back")}</>} ask={t("Tap again: it came back")} disabled={action.busy} onYes={returned} />}
            {canHand && !hand && (
              <button type="button" className="quiet" disabled={action.busy} onClick={() => setHand(true)}>
                <Hand size={15} aria-hidden /> {t("Delivered by hand")}
              </button>
            )}
          </div>
        </details>
      )}
      {hand && canHand && <HandDelivery order={order} offered={offered} onDone={(text) => (setHand(false), done(text))} onClose={() => setHand(false)} />}
    </Panel>
  )
}

/** The customer has the goods and the cash is collected, without the courier saying so. */
function HandDelivery({ order, offered, onDone, onClose }: { order: Schemas["Order"]; offered: Schemas["CourierAccount"][]; onDone: (text: string) => void; onClose: () => void }) {
  const own = order.shipment?.courier ?? ""
  const names = [...new Set([...offered.map((c) => c.courier), ...(own && own !== "manual" ? [own] : [])])]
  const [which, setWhich] = useState(own && own !== "manual" ? own : (names[0] ?? "other"))
  const [typed, setTyped] = useState("")
  const [tracking, setTracking] = useState("")
  const action = useAction()
  const label = (name: string) => offered.find((c) => c.courier === name)?.label ?? order.shipment?.label ?? name
  const send = (event: FormEvent) => {
    event.preventDefault()
    void action.run(async () => {
      const courier = which === "other" ? typed.trim() || null : which
      const result = await post<Schemas["OrderDecided"]>(`/admin/orders/${order.id}/delivered`, { courier, tracking: tracking.trim() || null } satisfies Schemas["HandDelivery"])
      onDone(withSms(t("Marked delivered. The cash is counted as collected."), result.sms))
    })
  }
  return (
    <form data-testid="hand-delivery-form" className="mt-3 grid gap-2 rounded-[12px] bg-(--hv) p-3" onSubmit={send}>
      <label className="field">
        <span>{t("Which courier?")}</span>
        <select value={which} onChange={(e) => setWhich(e.target.value)}>
          {names.map((name) => (
            <option key={name} value={name}>
              {label(name)}
            </option>
          ))}
          <option value="other">{t("Other")}</option>
        </select>
      </label>
      {which === "other" && (
        <label className="field">
          <span>{t("Courier name (optional)")}</span>
          <input maxLength={40} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={t("e.g. Sample Express")} />
        </label>
      )}
      <label className="field">
        <span>{t("Tracking ID (optional)")}</span>
        <input maxLength={40} value={tracking} onChange={(e) => setTracking(e.target.value)} />
      </label>
      <Problem text={action.error} />
      <div className="flex gap-2">
        <button type="submit" disabled={action.busy}>
          <Check size={15} aria-hidden /> {t("Mark delivered")}
        </button>
        <button type="button" className="quiet" onClick={onClose}>
          {t("Close")}
        </button>
      </div>
    </form>
  )
}
