// The order desk, and the list of all orders. Each row says who, where and what, with the phone as a link and one
// obvious next step in its stage: confirm after the call, book the courier, take a returned parcel back on the shelf
// (spec/08 §2.5, checked against the old screen). The list looks again every minute while the page is in view.

import { Check, ClipboardList, PackageCheck, Phone, PhoneCall, PhoneMissed, Plus, Printer, Truck, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { get, ORDERS_CHANGED, post, type Schemas } from "../api"
import { Badge, Loading, Nothing, PageHead, Pager, Search, Segmented, toast } from "../components/ui/kit"
import { ago, callLine, courierLine, riskLine, STATUS, statusWords, waitTone, who, withSms } from "../logic/order"
import { takaShown } from "../logic/money"
import { newKey } from "../logic/key"
import { Problem, Sure, useAction, useLoad } from "../ui"
import { openPrint } from "./Print"
import { num, when, words } from "../lang"

const t = words("orders")

const TABS = [
  ["pending", "To confirm"],
  ["confirmed", "To ship"],
  ["with_courier", "With courier"],
  ["returned", "Returned"],
  ["cancelled", "Cancelled"],
  ["", "All"],
] as const
type Tab = (typeof TABS)[number][0]
/** The tab an address like `#/orders?status=confirmed` asks for; else To confirm. */
export const orderTab = (asked: string | null): Tab => TABS.find(([key]) => key === asked)?.[0] ?? "pending"
const TIP: Record<Tab, string> = {
  pending: "Call these customers. Confirm if they want the order, cancel if they do not.",
  confirmed: "Confirmed: pack them and book the courier. Tick several to book them together.",
  with_courier: "With the courier. Their status is checked with the courier every 30 minutes.",
  returned: "The courier brought these back. When the parcel is in your hands, press Goods are back: its pieces go back in stock.",
  cancelled: "Cancelled orders. Their goods are back on the shelf.",
  "": "Every order, newest first.",
}
type Area = "" | "inside" | "outside"
type Courier = Schemas["CourierAccount"]
const PAGE = 20
const EVERY = 60_000
const TONE_CLASS = { plain: "soft", warn: "font-semibold text-(--warn)", bad: "font-semibold text-(--bad)" } as const

/** `#/orders?open=12` (a link from a support message): opens order 12 when there is one. */
function useOpenAsked() {
  useEffect(() => {
    const asked = new URLSearchParams(location.hash.split("?")[1] ?? "").get("open")?.replace(/\D/g, "")
    if (!asked) return
    void get<Schemas["OrderList"]>(`/admin/orders?q=${asked}&limit=1`).then(
      (found) => {
        const order = found.orders[0]
        if (order && String(order.number) === asked) location.replace(`#/orders/${order.id}`)
        else toast(t("No order #{number}", { number: asked }), true)
      },
      () => undefined,
    )
  }, [])
}

export function Orders({ start }: { start: Tab }) {
  useOpenAsked()
  const [status, setStatus] = useState(start)
  const [search, setSearch] = useState("")
  const [area, setArea] = useState<Area>("")
  const [offset, setOffset] = useState(0)
  const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
  if (search) query.set("q", search)
  else if (status) query.set("status", status)
  if (area) query.set("area", area)
  const { data, error, again } = useLoad(() => get<Schemas["OrderList"]>(`/admin/orders?${query}`), [status, search, area, offset])
  // ticked for printing or booking; a new list starts with none, a refresh keeps them
  const [chosen, setChosen] = useState<string[]>([])
  useEffect(() => setChosen([]), [status, search, area, offset])
  const shown = data?.orders.map((o) => o.id) ?? []
  const ticked = shown.filter((id) => chosen.includes(id))
  const all = shown.length > 0 && ticked.length === shown.length
  const tick = (id: string, on: boolean) => setChosen((now) => (on ? [...now, id] : now.filter((x) => x !== id)))
  const counted = {
    pending: data?.counts.pending,
    confirmed: data?.counts.confirmed,
    with_courier: data?.counts.with_courier,
    returned: data?.counts.returned,
    cancelled: data?.counts.cancelled,
    "": data?.counts.all,
  }
  // the courier booked from this desk: the shop's default, unless another is chosen once for the whole list
  const couriers = useLoad(() => get<Schemas["CourierSettings"]>("/admin/couriers"), [])
  const offered = couriers.data?.couriers.filter((c) => c.on) ?? []
  const [picked, setPicked] = useState("")
  const courier = offered.find((c) => c.courier === picked) ?? offered.find((c) => c.default) ?? offered[0] ?? null
  const usual = couriers.data?.couriers.find((c) => c.default) ?? null

  const booking = useAction()
  const busy = useRef(false)
  busy.current = booking.busy
  // new orders appear on their own: every minute while the page is in view, never during a bulk booking
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === "visible" && !busy.current) again()
    }, EVERY)
    return () => clearInterval(timer)
  }, [again])

  const checking = useAction()
  const checkUpdates = () =>
    checking.run(async () => {
      const found = await post<Schemas["CourierSync"]>("/admin/couriers/sync")
      toast(found.changed ? t.count(found.changed, "{n} order updated", "{n} orders updated") : found.failed ? t.count(found.failed, "The courier did not answer for {n} parcel", "The courier did not answer for {n} parcels") : t("No courier changes"), found.failed > 0 && !found.changed)
      window.dispatchEvent(new Event(ORDERS_CHANGED))
      again()
    })
  const bookTicked = () =>
    booking.run(async () => {
      if (!courier) return
      const toBook = data?.orders.filter((o) => ticked.includes(o.id) && o.status === "confirmed") ?? []
      let booked = 0
      let told = 0
      const failed: string[] = []
      // one after the other: each order is its own booking, and pressing twice books once
      for (const order of toBook) {
        try {
          const done = await post<Schemas["OrderDecided"]>(`/admin/orders/${order.id}/book`, { courier: courier.courier } satisfies Schemas["Booking"])
          booked++
          if (done.sms === "queued") told++
        } catch (problem) {
          failed.push(`#${order.number}: ${(problem as Error).message}`)
        }
      }
      const said = failed.length ? t("{n} booked with {courier}; {failed} not booked", { n: booked, courier: courier.label, failed: failed.length }) : t("{n} booked with {courier}", { n: booked, courier: courier.label })
      toast(told ? `${said} · ${t.count(told, "{n} customer will get an SMS.", "{n} customers will get an SMS.")}` : said, failed.length > 0)
      if (failed.length) booking.setError(failed.join(" · "))
      setChosen([])
      window.dispatchEvent(new Event(ORDERS_CHANGED))
      again()
    })
  const shipping = status === "confirmed" && !search

  return (
    <>
      <PageHead title={t("Orders")} icon={ClipboardList} sub={t("Call new customers, book the courier, follow the parcels. Search by number, phone, name, product or place.")}>
        <a className="button" href="#/orders/new">
          <Plus size={16} aria-hidden /> {t("New order")}
        </a>
      </PageHead>
      <Segmented
        label={t("Which orders")}
        value={search ? null : status}
        options={TABS.map(([key, label]) => [key, counted[key] === undefined ? t(label) : `${t(label)}  ${num(counted[key])}`] as const)}
        onChange={(key) => (setStatus(key), setOffset(0))}
      />
      {!search && (
        <p className="tip mt-3!">
          <PhoneCall size={16} className="flex-none text-(--acc)" aria-hidden />
          <span>
            {t(TIP[status])}{" "}
            {status === "with_courier" && (
              <button type="button" className="link" disabled={checking.busy} onClick={checkUpdates}>
                {t("Check courier updates")}
              </button>
            )}
          </span>
        </p>
      )}
      <Problem text={checking.error} />
      <div className="row">
        <Search label={t("Number, phone, name, product or place")} onSearch={(words) => (setSearch(words), setOffset(0))} />
        <Segmented<Area>
          label={t("Where it goes")}
          value={area}
          options={[
            ["", t("Everywhere")],
            ["inside", t("Inside Dhaka")],
            ["outside", t("Outside Dhaka")],
          ]}
          onChange={(key) => (setArea(key), setOffset(0))}
        />
      </div>
      {!!data?.orders.length && (
        <div className="print-bar" role="group" aria-label={t("Print or book the ticked orders")}>
          <span className="mr-auto text-[13px] text-(--tx2)">{ticked.length ? t("{n} ticked", { n: ticked.length }) : shipping ? t("Tick orders to print them or book them together") : t("Tick orders to print them together")}</span>
          {ticked.length > 0 &&
            (["label", "slip", "invoice"] as const).map((doc) => (
              <button key={doc} type="button" className="quiet" onClick={() => openPrint(doc, ticked)}>
                <Printer size={15} aria-hidden /> {doc === "label" ? t("Labels") : doc === "slip" ? t("Packing slips") : t("Invoices")}
              </button>
            ))}
          {shipping && courier && (
            <>
              {offered.length > 1 && (
                <select aria-label={t("Courier for these orders")} className="w-auto!" value={courier.courier} onChange={(e) => setPicked(e.target.value)}>
                  {offered.map((c) => (
                    <option key={c.courier} value={c.courier}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}
              <button type="button" disabled={!ticked.length || booking.busy} onClick={bookTicked}>
                <Truck size={15} aria-hidden /> {ticked.length ? t("Book {n} with {courier}", { n: ticked.length, courier: courier.label }) : t("Book with {courier}", { courier: courier.label })}
              </button>
            </>
          )}
        </div>
      )}
      <Problem text={booking.error} />
      {shipping && usual && (!usual.connected || !usual.on) && (
        <p className="tip mt-0!">
          <Truck size={16} className="flex-none text-(--warn)" aria-hidden />
          {!usual.on ? t("{courier} is switched off.", { courier: usual.label }) : t("{courier} is not connected: booking records a test parcel only. Add {keys} on the server.", { courier: usual.label, keys: usual.missing.join(", ") })}{" "}
          <a href="#/couriers">{t("Courier settings")}</a>
        </p>
      )}
      <Problem text={error} />
      {!data && !error && <Loading />}
      {data && data.orders.length === 0 && <Nothing icon={ClipboardList} title={search ? t("No order matches") : t("No orders here")} />}
      {!!data?.orders.length && (
        <div className="card enter p-0!">
          <div className="order-row hidden! py-2.5! text-[12px] font-semibold tracking-[0.06em] text-(--tx3) uppercase lg:grid!">
            <label className="flex items-center gap-2">
              <input type="checkbox" aria-label={t("Tick every order on this page")} checked={all} onChange={(e) => setChosen(e.target.checked ? shown : [])} />
              {t("Order")}
            </label>
            <span>{t("Customer")}</span>
            <span>{t("Phone")}</span>
            <span className="text-right">{t("Total")}</span>
            <span>{status === "with_courier" || status === "returned" ? t("Courier") : t("Placed")}</span>
            <span>{status === "confirmed" ? t("Hand to courier") : status === "returned" ? t("The goods") : t("Next")}</span>
          </div>
          {data.orders.map((order) => (
            <Row key={order.id} order={order} courier={courier} ticked={chosen.includes(order.id)} onTick={(on) => tick(order.id, on)} onChange={again} />
          ))}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
    </>
  )
}

function Row({ order, courier, ticked, onTick, onChange }: { order: Schemas["Order"]; courier: Courier | null; ticked: boolean; onTick: (on: boolean) => void; onChange: () => void }) {
  const action = useAction()
  const changed = (text: string) => {
    toast(text)
    window.dispatchEvent(new Event(ORDERS_CHANGED))
    onChange()
  }
  const decide = (what: "confirm" | "cancel") =>
    action.run(async () => {
      const done = await post<Schemas["OrderDecided"]>(`/admin/orders/${order.id}/${what}`, {} satisfies Schemas["Decision"])
      changed(withSms(what === "confirm" ? t("#{number} confirmed", { number: String(order.number) }) : t("#{number} cancelled", { number: String(order.number) }), done.sms))
    })
  // one key for each call: a press repeated after a lost reply writes one call
  const [callKey, setCallKey] = useState(newKey)
  const noAnswer = () =>
    action.run(async () => {
      await post<Schemas["OrderOne"]>(`/admin/orders/${order.id}/calls`, { request_id: callKey, outcome: "no_answer" } satisfies Schemas["OrderCallDone"])
      setCallKey(newKey())
      changed(t("#{number}: no answer written down", { number: String(order.number) }))
    })
  const book = () =>
    action.run(async () => {
      if (!courier) return
      const done = await post<Schemas["OrderDecided"]>(`/admin/orders/${order.id}/book`, { courier: courier.courier } satisfies Schemas["Booking"])
      const parcel = done.order.shipment
      const said = t("#{number} booked with {courier}", { number: String(order.number), courier: courier.label })
      const tracking = parcel?.tracking_code ? ` · ${t("tracking {code}", { code: parcel.tracking_code })}` : ""
      changed(withSms(`${said}${tracking}${parcel?.placeholder ? ` ${t("(test parcel: not connected)")}` : ""}`, done.sms))
    })
  const restock = () =>
    action.run(async () => {
      const done = await post<Schemas["OrderRestocked"]>(`/admin/orders/${order.id}/restock`)
      const back = t.count(done.pieces, "#{number}: {n} piece back in stock", "#{number}: {n} pieces back in stock", { number: String(order.number) })
      changed(done.uncounted.length ? `${back} ${t("(not counted: {items})", { items: done.uncounted.join(", ") })}` : back)
    })
  const parcel = order.shipment
  const atCourier = order.status === "booked" || order.status === "in_transit" || order.status === "returned"
  // only a number that cancelled or returned before is worth a word on the desk
  const risk = order.status === "pending" && order.risk.refused > 0 ? riskLine(order.risk) : null
  const late = waitTone(order.status, order.created_at)
  const calls = order.status === "pending" ? callLine(order.calls) : null

  return (
    <article className="order-row border-t border-(--bd)" data-order={order.number}>
      <span className="flex items-center gap-2">
        <input type="checkbox" aria-label={t("Tick order {number}", { number: String(order.number) })} checked={ticked} onChange={(e) => onTick(e.target.checked)} />
        <a href={`#/orders/${order.id}`} className="order-number" aria-label={t("Open order {number}", { number: String(order.number) })}>
          #{order.number}
        </a>
      </span>
      <div className="col-span-2 flex min-w-0 gap-3 lg:col-span-1">
        <span className="hidden h-9 w-9 flex-none place-items-center rounded-full bg-(--acc2) font-semibold text-(--acc) sm:grid" aria-hidden>
          {order.first_name.slice(0, 1).toUpperCase()}
        </span>
        <div className="min-w-0">
          <div className="text-[14px]">
            <strong>{who(order)}</strong> <span className="soft">· {[order.address, order.area, order.district].filter(Boolean).join(", ")}</span>
          </div>
          <div className="text-[13px] text-(--tx2)">{order.items.map((item) => `${num(item.quantity)} × ${item.title}${item.variant_title === "Default" ? "" : ` (${item.variant_title})`}`).join(", ")}</div>
          {risk && <div className={`mt-1 text-[12.5px] ${TONE_CLASS[risk.tone]}`}>{risk.text}</div>}
          {calls && (
            <div className={`mt-1 text-[12.5px] ${TONE_CLASS.warn}`}>
              <PhoneCall size={13} className="mr-1 inline align-[-2px]" aria-hidden />
              {calls}
            </div>
          )}
          {order.note && <div className="note mt-1 text-[12.5px]">{t("Note: {note}", { note: order.note })}</div>}
        </div>
      </div>
      <a href={`tel:${order.phone}`} className="inline-flex items-center gap-1.5 font-medium whitespace-nowrap">
        <Phone size={14} aria-hidden /> {order.phone}
      </a>
      <strong className="text-right tabular-nums">{takaShown(order.total_paisa)}</strong>
      {atCourier && parcel ? (
        <span className="soft min-w-0 truncate" title={parcel.tracking_code ? t("Tracking {code}", { code: parcel.tracking_code }) : undefined}>
          {courierLine(parcel)}
        </span>
      ) : (
        <span className={`whitespace-nowrap ${TONE_CLASS[late]}`} data-late={late} title={when(order.created_at, { dateStyle: "medium", timeStyle: "short" })}>
          {ago(order.created_at)}
        </span>
      )}
      <div className="col-span-2 flex flex-wrap items-center gap-2 lg:col-span-1">
        {order.status === "pending" && (
          <>
            <button type="button" className="max-lg:flex-1" disabled={action.busy} onClick={() => decide("confirm")}>
              <Check size={15} aria-hidden /> {t("Confirm")}
            </button>
            <button type="button" className="quiet max-lg:flex-1" disabled={action.busy} onClick={noAnswer}>
              <PhoneMissed size={15} aria-hidden /> {t("No answer")}
            </button>
            <span className="max-lg:flex-1 [&>button]:w-full">
              <Sure label={<><X size={15} aria-hidden /> {t("Cancel")}</>} ask={t("Tap again")} disabled={action.busy} onYes={() => decide("cancel")} />
            </span>
          </>
        )}
        {order.status === "confirmed" && courier && (
          <button type="button" className="max-lg:flex-1" disabled={action.busy} onClick={book}>
            <Truck size={15} aria-hidden /> {t("Book {courier}", { courier: courier.label })}
          </button>
        )}
        {order.status === "returned" && !order.restocked_at && (
          <span className="max-lg:flex-1 [&>button]:w-full">
            <Sure label={<><PackageCheck size={15} aria-hidden /> {t("Goods are back")}</>} ask={t("Parcel in hand? Tap again")} disabled={action.busy} onYes={restock} />
          </span>
        )}
        {order.status === "returned" && order.restocked_at && <Badge tone="good">{t("Back in stock")}</Badge>}
        {!["pending", "returned"].includes(order.status) && !(order.status === "confirmed" && courier) && <Badge tone={STATUS[order.status]?.[1]}>{statusWords(order.status)}</Badge>}
        <Problem text={action.error} />
      </div>
    </article>
  )
}
