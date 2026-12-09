// The till's receipt (spec/03 R-PR1..3): 80 mm wide, printed from the browser. Shown in the same kind of pop-up as
// invoices and labels (Print.tsx); printing sends only the receipt. Black on white whatever the screen's colours.

import { Printer, TriangleAlert, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { get, type Schemas } from "../api"
import { Barcode } from "../components/ui/barcode"
import { takaPrinted as takaShown } from "../logic/money"
import { known, words } from "../lang"
import { useLoad } from "../ui"

// only the pop-up's own buttons and warnings follow the language: the receipt printed for the customer stays English
const t = words("print")

type Sale = Schemas["CounterSale"]

const OPEN = "shop-admin-receipt"
const LABEL: Record<string, string> = { cash: "Cash", bkash: "bKash", card: "Card", due: "On credit (due)" }

/** What is printed under the receipt's barcode; the till's scan box opens a return for it. */
export const receiptBarcode = (number: number) => `KC${number}`

/** Shows this sale's receipt in a pop-up, ready to print. */
export function openReceipt(id: string) {
  window.dispatchEvent(new CustomEvent(OPEN, { detail: id }))
}

export function ReceiptHost() {
  const [id, setId] = useState<string | null>(null)
  useEffect(() => {
    const open = (event: Event) => setId((event as CustomEvent<string>).detail)
    // another screen: the pop-up belongs to the one it was opened on
    const moved = () => setId(null)
    window.addEventListener(OPEN, open)
    window.addEventListener("hashchange", moved)
    return () => {
      window.removeEventListener(OPEN, open)
      window.removeEventListener("hashchange", moved)
    }
  }, [])
  if (!id) return null
  return createPortal(<ReceiptDialog key={id} id={id} onClose={() => setId(null)} />, document.body)
}

function ReceiptDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const shop = useLoad(() => get<Schemas["ShopSettings"]>("/admin/settings"), [])
  const sale = useLoad(() => get<Sale>(`/admin/counter/sales/${id}`), [id])
  const ready = shop.data && sale.data
  const printButton = useRef<HTMLButtonElement>(null)
  const layer = useRef<HTMLDivElement>(null)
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
  useEffect(() => {
    if (ready) printButton.current?.focus()
  }, [ready])
  return (
    <div ref={layer} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("Receipt")} className="print-dialog" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="print-root print-panel receipt-panel">
        <style>{"@page { size: 80mm auto; margin: 0; }"}</style>
        <div className="print-toolbar">
          <strong className="mr-auto">{t("Receipt {receipt}", { receipt: sale.data?.receipt ?? "…" })}</strong>
          <button ref={printButton} type="button" disabled={!ready} onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> {t("Print")}
          </button>
          <button type="button" className="quiet" aria-label={t("Close")} onClick={onClose}>
            <X size={16} aria-hidden /> {t("Close")}
          </button>
          {(shop.error || sale.error) && (
            <p className="print-warning">
              <TriangleAlert size={15} aria-hidden /> {known(shop.error || sale.error)}
            </p>
          )}
        </div>
        {ready && (
          <section className="print-page print-doc-receipt">
            <ReceiptBody sale={sale.data!} shop={shop.data!} />
          </section>
        )}
      </div>
    </div>
  )
}

function Line({ label, amount, strong }: { label: string; amount: string; strong?: boolean }) {
  return (
    <div className={strong ? "rc-row rc-grand" : "rc-row"}>
      <span>{label}</span>
      <span>{amount}</span>
    </div>
  )
}

export function ReceiptBody({ sale, shop }: { sale: Sale; shop: Schemas["ShopSettings"] }) {
  const at = new Date(sale.created_at).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })
  const parts = (["cash", "bkash", "card", "due"] as const).filter((m) => sale.parts[`${m}_paisa`] > 0)
  const returned = sale.refunded_paisa + sale.returned_due_paisa
  // loyalty points come off like a discount, but are shown on their own line
  const saved = sale.items_paisa + (sale.tax_included ? 0 : sale.tax_paisa) - sale.total_paisa - sale.points_paisa
  return (
    <>
      <div className="rc-shop">{shop.shop_name ?? ""}</div>
      {shop.address && <div className="rc-center">{shop.address}</div>}
      {shop.phone && <div className="rc-center">{shop.phone}</div>}
      {sale.tax_number && <div className="rc-center">{`${sale.tax_name} no. ${sale.tax_number}`}</div>}
      <div className="rc-rule" />
      <div className="rc-row">
        <strong>Receipt {sale.receipt}</strong>
        <span>{at}</span>
      </div>
      {(sale.name || sale.phone) && <div>{[sale.name, sale.phone].filter(Boolean).join(" · ")}</div>}
      <div className="rc-rule" />
      {sale.items.map((item) => (
        <div key={item.id} className="rc-item">
          <div>{item.variant_title ? `${item.title} · ${item.variant_title}` : item.title}</div>
          <div className="rc-row">
            <span>
              {item.quantity} × {takaShown(item.unit_price_paisa)}
            </span>
            <span>{takaShown(item.unit_price_paisa * item.quantity)}</span>
          </div>
        </div>
      ))}
      <div className="rc-rule" />
      <Line label="Items" amount={takaShown(sale.items_paisa)} />
      {saved > 0 && <Line label="Discount" amount={`−${takaShown(saved)}`} />}
      {sale.points_used > 0 && <Line label={`Points used (${sale.points_used})`} amount={`−${takaShown(sale.points_paisa)}`} />}
      {sale.tax_paisa > 0 && <Line label={sale.tax_included ? `${sale.tax_name} (included in the prices)` : sale.tax_name} amount={takaShown(sale.tax_paisa)} />}
      {returned > 0 && <Line label="Returned, money given back" amount={`−${takaShown(returned)}`} />}
      <Line label={returned > 0 ? "Total after returns" : "Total"} amount={takaShown(sale.total_paisa - returned)} strong />
      {parts.length > 1 || parts[0] === "due" ? parts.map((m) => <Line key={m} label={LABEL[m]!} amount={takaShown(sale.parts[`${m}_paisa`])} />) : <Line label={`Paid by ${LABEL[parts[0] ?? sale.payment] ?? "Cash"}`} amount={takaShown(sale.total_paisa)} />}
      {sale.received_paisa != null && sale.change_paisa > 0 && (
        <>
          <Line label="Cash received" amount={takaShown(sale.received_paisa)} />
          <Line label="Change" amount={takaShown(sale.change_paisa)} />
        </>
      )}
      {sale.bkash_trx && <div>bKash TrxID {sale.bkash_trx}</div>}
      <div className="rc-code">
        <Barcode text={receiptBarcode(sale.number)} height={40} module={1.3} />
      </div>
      <div className="rc-center">Served by {sale.staff_name}. Keep this receipt for returns. Thank you!</div>
    </>
  )
}
