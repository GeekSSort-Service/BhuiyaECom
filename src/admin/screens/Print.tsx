// Invoices (A4), packing slips (A4) and delivery labels (100 × 150 mm) for one order or many, one per page
// (spec/02 R70-R74). Shown in a pop-up over the screen it was opened from; printing sends only the pages.
// Always black on white, whatever the screens' light or dark setting.

import { Printer, TriangleAlert, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { get, type Schemas } from "../api"
import { Barcode, orderCode } from "../components/ui/barcode"
import { takaPrinted as takaShown } from "../logic/money"
import { labelCode, who } from "../logic/order"
import { known, words } from "../lang"
import { useLoad } from "../ui"

// only the pop-up's own buttons and warnings follow the language: the pages printed for the customer stay English
const t = words("print")

export type Doc = "invoice" | "slip" | "label"
type Order = Schemas["Order"]
type Shop = Schemas["ShopSettings"]

const NAMES: Record<Doc, string> = { invoice: "Invoice", slip: "Packing slip", label: "Delivery label" }
const PAGE: Record<Doc, string> = { invoice: "A4", slip: "A4", label: "100mm 150mm" }

const day = (at: string) => new Date(at).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric" })
const units = (order: Order) => order.items.reduce((n, item) => n + item.quantity, 0)
const variant = (title: string) => (title === "Default" ? "" : title)
const address = (order: Order) => [order.address, order.area, order.district].filter(Boolean).join(", ")
/** Cash on delivery only, for now: an order counts as paid once it is delivered. */
const paid = (order: Order) => order.status === "delivered"
const shopLine = (shop: Shop) => [shop.shop_name, shop.address, shop.phone, shop.email].filter(Boolean).join(" · ")

const OPEN = "shop-admin-print"

/** Shows the documents for these orders in a pop-up, ready to print. */
export function openPrint(doc: Doc, ids: string[]) {
  window.dispatchEvent(new CustomEvent(OPEN, { detail: { doc, ids } }))
}

/** Listens for `openPrint` and shows the pop-up. Placed once, on top of everything (and outside the screens, so that
 * printing can leave the screens out). */
export function PrintHost() {
  const [asked, setAsked] = useState<{ doc: Doc; ids: string[] } | null>(null)
  useEffect(() => {
    const open = (event: Event) => setAsked((event as CustomEvent<{ doc: Doc; ids: string[] }>).detail)
    // another screen: the pop-up belongs to the one it was opened on
    const moved = () => setAsked(null)
    window.addEventListener(OPEN, open)
    window.addEventListener("hashchange", moved)
    return () => {
      window.removeEventListener(OPEN, open)
      window.removeEventListener("hashchange", moved)
    }
  }, [])
  if (!asked) return null
  return createPortal(<Print key={asked.ids.join(",") + asked.doc} doc={asked.doc} ids={asked.ids} onClose={() => setAsked(null)} />, document.body)
}

function Print({ doc, ids, onClose }: { doc: Doc; ids: string[]; onClose: () => void }) {
  const shop = useLoad(() => get<Shop>("/admin/settings"), [])
  // in the order they were asked for; one that is gone is left out
  const orders = useLoad(async () => (await Promise.all(ids.slice(0, 100).map((id) => get<Schemas["OrderOne"]>(`/admin/orders/${id}`).then((one) => one.order, () => null)))).filter((o): o is Order => o !== null), [ids.join(",")])
  const ready = shop.data && orders.data
  const name = t(NAMES[doc])
  const title = orders.data?.length === 1 ? t("{doc} #{number}", { doc: name, number: String(orders.data[0]!.number) }) : orders.data ? t("{doc} × {n}", { doc: name, n: orders.data.length }) : name
  const printButton = useRef<HTMLButtonElement>(null)
  const layer = useRef<HTMLDivElement>(null)

  // while it is open: the screen behind does not scroll, Escape closes, and focus comes back where it was
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const scroll = document.body.style.overflow
    document.body.style.overflow = "hidden"
    layer.current?.focus()
    const keys = (event: KeyboardEvent) => event.key === "Escape" && onClose()
    window.addEventListener("keydown", keys)
    return () => {
      document.body.style.overflow = scroll
      window.removeEventListener("keydown", keys)
      before?.focus?.()
    }
  }, [onClose])
  // ready to print with Enter as soon as the pages are there
  useEffect(() => {
    if (ready) printButton.current?.focus()
  }, [ready])

  const missing = shop.data && [!shop.data.shop_name && "name", !shop.data.phone && "phone", !shop.data.address && "address"].filter(Boolean)
  const cancelled = orders.data?.filter((o) => o.status === "cancelled") ?? []

  return (
    <div ref={layer} tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} className="print-dialog" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="print-root print-panel">
      <style>{`@page { size: ${PAGE[doc]}; margin: 0; }`}</style>
      <div className="print-toolbar">
        <strong className="mr-auto">
          {title} · {orders.data ? t.count(orders.data.length, "{n} order", "{n} orders") : t("loading…")}
        </strong>
        <button ref={printButton} type="button" disabled={!ready || !orders.data?.length} onClick={() => window.print()}>
          <Printer size={16} aria-hidden /> {t("Print")}
        </button>
        <button type="button" className="quiet" aria-label={t("Close")} onClick={onClose}>
          <X size={16} aria-hidden /> {t("Close")}
        </button>
        {missing && missing.length > 0 && (
          <p className="print-warning">
            <TriangleAlert size={15} aria-hidden />{" "}
            {t.count(missing.length, "The shop's {fields} is not set, so it is not printed.", "The shop's {fields} are not set, so they are not printed.", { fields: missing.map((field) => t(String(field))).join(", ") })}{" "}
            <a href="#/settings" onClick={onClose}>
              {t("Add in Settings")}
            </a>
          </p>
        )}
        {cancelled.length > 0 && (
          <p className="print-warning">
            <TriangleAlert size={15} aria-hidden />{" "}
            {t.count(cancelled.length, '{numbers} is cancelled: printed with "CANCELLED" across.', '{numbers} are cancelled: printed with "CANCELLED" across.', { numbers: cancelled.map((o) => `#${o.number}`).join(", ") })}
          </p>
        )}
        {(shop.error || orders.error) && <p className="print-warning">{known(shop.error || orders.error)}</p>}
        {orders.data?.length === 0 && <p className="print-warning">{t("None of these orders was found.")}</p>}
      </div>
      {ready &&
        orders.data!.map((order) => (
          <section key={order.id} className={`print-page print-doc-${doc}`} data-print={order.number}>
            {order.status === "cancelled" && <div className="print-void">CANCELLED</div>}
            {doc === "invoice" && <Invoice order={order} shop={shop.data!} />}
            {doc === "slip" && <Slip order={order} shop={shop.data!} />}
            {doc === "label" && <Label order={order} shop={shop.data!} />}
          </section>
        ))}
      </div>
    </div>
  )
}

function Totals({ order }: { order: Order }) {
  return (
    <table className="print-totals">
      <tbody>
        <tr>
          <td>Items</td>
          <td>{takaShown(order.subtotal_paisa)}</td>
        </tr>
        {order.discount_paisa > 0 && (
          <tr>
            <td>Discount</td>
            <td>−{takaShown(order.discount_paisa)}</td>
          </tr>
        )}
        <tr>
          <td>Delivery ({order.district})</td>
          <td>{order.delivery_paisa === 0 ? "Free" : takaShown(order.delivery_paisa)}</td>
        </tr>
        {order.advance && (
          <tr>
            <td>Paid in advance</td>
            <td>−{takaShown(order.advance.amount_paisa)}</td>
          </tr>
        )}
        <tr className="print-grand">
          <td>{paid(order) ? "Total paid" : "Amount to pay"}</td>
          <td>{takaShown(paid(order) ? order.total_paisa : order.due_paisa)}</td>
        </tr>
      </tbody>
    </table>
  )
}

/** The bill: what was bought, at what price, and what is still owed. */
function Invoice({ order, shop }: { order: Order; shop: Shop }) {
  const done = paid(order)
  return (
    <>
      <header className="inv-head">
        <div>
          <div className="inv-shop">{shop.shop_name ?? ""}</div>
          {shop.address && <div className="print-small">{shop.address}</div>}
          <div className="print-small">{[shop.phone, shop.email].filter(Boolean).join(" · ")}</div>
        </div>
        <div className="inv-title">Invoice</div>
      </header>

      <div className="inv-facts">
        <div>
          <span className="print-label">Invoice no.</span>
          <strong>INV-{order.number}</strong>
        </div>
        <div>
          <span className="print-label">Date</span>
          {day(order.created_at)}
        </div>
        <div>
          <span className="print-label">Order</span>#{order.number}
        </div>
        <div>
          <span className="print-label">Payment</span>
          {done ? "Paid" : "Cash on delivery"}
        </div>
      </div>

      <div className="inv-parties">
        <div>
          <span className="print-label">Bill to</span>
          <div className="print-strong">{who(order)}</div>
          <div>{order.phone}</div>
          <div>{address(order)}</div>
        </div>
        <div className={done ? "inv-stamp inv-stamp-paid" : "inv-stamp"}>{done ? "PAID" : "DUE ON DELIVERY"}</div>
      </div>

      <table className="inv-table">
        <thead>
          <tr>
            <th>#</th>
            <th>Description</th>
            <th className="print-num">Qty</th>
            <th className="print-num">Unit price</th>
            <th className="print-num">Amount</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td>
                <span className="print-strong">{item.title}</span>
                {variant(item.variant_title) && <span> · {variant(item.variant_title)}</span>}
                {item.sku && <div className="print-small">SKU {item.sku}</div>}
              </td>
              <td className="print-num">{item.quantity}</td>
              <td className="print-num">{takaShown(item.unit_price_paisa)}</td>
              <td className="print-num">{takaShown(item.unit_price_paisa * item.quantity)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="inv-end">
        <div className="inv-terms">
          <span className="print-label">Payment terms</span>
          {done ? "Paid in full. Thank you." : `Pay ${takaShown(order.due_paisa)} in cash to the delivery person. Open the parcel and check it before you pay.`}
          <div className="inv-code">
            <Barcode text={orderCode(order.number)} height={34} module={1.4} />
          </div>
        </div>
        <Totals order={order} />
      </div>

      <footer className="print-foot">
        Thank you for shopping{shop.shop_name ? ` with ${shop.shop_name}` : ""}.{shop.phone ? ` Questions about this invoice: ${shop.phone}.` : ""} Made by computer; no signature needed.
      </footer>
    </>
  )
}

/** What is in the box: for packing, and for the customer to check it. No money on it. */
function Slip({ order, shop }: { order: Order; shop: Shop }) {
  const pieces = units(order)
  return (
    <>
      <header className="slip-head">
        <div>
          <div className="slip-title">Packing slip</div>
          <div className="slip-order">Order #{order.number}</div>
          <div className="print-small">
            Placed {day(order.created_at)}
            {shop.shop_name ? ` · ${shop.shop_name}` : ""}
          </div>
        </div>
        <Barcode text={orderCode(order.number)} height={52} />
      </header>

      <div className="slip-to">
        <span className="print-label">Ship to</span>
        <div className="slip-name">{who(order)}</div>
        <div className="print-strong">{order.phone}</div>
        <div>{[order.address, order.area].filter(Boolean).join(", ")}</div>
        <div className="print-strong">{order.district}</div>
      </div>

      <div className="slip-count">
        In this parcel: <strong>{pieces} {pieces === 1 ? "piece" : "pieces"}</strong>, {order.items.length} {order.items.length === 1 ? "product" : "products"}
      </div>

      {order.note && (
        <div className="print-note">
          <span className="print-label">Customer's note</span> {order.note}
        </div>
      )}

      <table className="slip-table">
        <thead>
          <tr>
            <th className="print-tick">Packed</th>
            <th className="slip-qty">Qty</th>
            <th>Product</th>
            <th>SKU</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item, i) => (
            <tr key={i}>
              <td className="print-tick">
                <span className="print-box" />
              </td>
              <td className="slip-qty">
                <span className="slip-qty-box">{item.quantity}</span>
              </td>
              <td>
                <span className="print-strong">{item.title}</span>
                {variant(item.variant_title) && <div>{variant(item.variant_title)}</div>}
              </td>
              <td className="slip-sku">{item.sku ?? "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="slip-checks">
        <span className="print-label">Before closing the box</span>
        {["Every item in", "Expiry dates checked", "Fragile items wrapped", "Invoice inside", "Box sealed"].map((check) => (
          <span key={check} className="slip-check">
            <span className="print-box" /> {check}
          </span>
        ))}
      </div>

      <div className="print-signs">
        <div>Packed by</div>
        <div>Checked by</div>
        <div>Date and time</div>
      </div>

      <footer className="print-foot">
        This slip lists what is in your parcel; prices are on the invoice.{shop.phone ? ` Something missing or wrong? Call ${shop.phone}.` : ""}
      </footer>
    </>
  )
}

function Label({ order, shop }: { order: Order; shop: Shop }) {
  const parcel = order.shipment
  return (
    <>
      <div className="label-top">
        <span className="print-strong">{shop.shop_name ?? ""}</span>
        <span className="print-strong">{parcel ? parcel.label.toUpperCase() : "CASH ON DELIVERY"}</span>
      </div>
      <div className="label-to">
        <div className="print-label">To</div>
        <div className="label-name">{who(order)}</div>
        <div className="label-phone">{order.phone}</div>
        <div>{[order.address, order.area].filter(Boolean).join(", ")}</div>
        <div className="label-city">{order.district}</div>
      </div>
      <div className="label-cod">{paid(order) ? "PAID: DO NOT COLLECT" : `COLLECT CASH ${takaShown(order.due_paisa)}`}</div>
      <div className="label-code">
        <Barcode text={labelCode(order)} height={60} module={2} />
      </div>
      <div className="label-meta">
        <span>Order #{order.number}</span>
        {parcel?.tracking_code && <span>Tracking {parcel.tracking_code}</span>}
        <span>
          {units(order)} {units(order) === 1 ? "piece" : "pieces"}
        </span>
        <span>{day(order.created_at)}</span>
      </div>
      {order.note && <div className="label-note">Note: {order.note}</div>}
      <div className="label-from">From: {shopLine(shop)}</div>
    </>
  )
}
