// Barcode labels to stick on products: name, price and barcode, one label per page of a label printer (38 × 25 mm or
// 50 × 30 mm). A product with no barcode is given a shop barcode by the server on its first print, so the till finds
// it when the label is scanned. Shown in a pop-up over the screen, like the invoices in Print.tsx; printing sends only
// the labels. The labels themselves stay English with Western digits, like every printed page.

import { Printer, X } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { post, type Schemas } from "../api"
import { Barcode } from "../components/ui/barcode"
import { takaPrinted } from "../logic/money"
import { known, words } from "../lang"
import { useLoad } from "../ui"
import { rememberedSize, REMEMBERED, sheet, SIZES, type LabelAsk, type Size } from "../logic/labels"

export type { LabelAsk }

const t = words("stock")

/** The pop-up with the labels, ready to print. `onMade` is called when a product was just given a shop barcode. */
export function LabelSheet({ asked, onClose, onMade }: { asked: LabelAsk[]; onClose: () => void; onMade?: () => void }) {
  const [size, setSize] = useState<Size>(rememberedSize)
  const ids = [...new Set(asked.map((one) => one.variant))]
  const found = useLoad(() => post<Schemas["LabelList"]>("/admin/labels", { variant_ids: ids } satisfies Schemas["LabelsAsked"]), [ids.join(",")])
  const labels = found.data ? sheet(asked, found.data.items) : []
  const made = found.data?.items.filter((item) => item.made).length ?? 0
  const printButton = useRef<HTMLButtonElement>(null)
  const layer = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (made) onMade?.()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [made])
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null
    const scroll = document.body.style.overflow
    document.body.style.overflow = "hidden"
    layer.current?.focus()
    const keys = (event: KeyboardEvent) => event.key === "Escape" && onClose()
    window.addEventListener("keydown", keys)
    window.addEventListener("hashchange", onClose)
    return () => {
      document.body.style.overflow = scroll
      window.removeEventListener("keydown", keys)
      window.removeEventListener("hashchange", onClose)
      before?.focus?.()
    }
  }, [onClose])
  useEffect(() => {
    if (found.data) printButton.current?.focus()
  }, [found.data])

  const choose = (chosen: Size) => {
    setSize(chosen)
    try {
      localStorage.setItem(REMEMBERED, chosen)
    } catch {
      /* private window: chosen for now only */
    }
  }
  const [width, height] = size.split("x")

  return createPortal(
    <div ref={layer} tabIndex={-1} role="dialog" aria-modal="true" aria-label={t("Barcode labels")} className="print-dialog" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="print-root print-panel">
        <style>{`@page { size: ${width}mm ${height}mm; margin: 0; }`}</style>
        <div className="print-toolbar">
          <strong className="mr-auto">
            {t("Barcode labels")} · {found.data ? t.count(labels.length, "{n} label", "{n} labels") : t("loading…")}
          </strong>
          <select aria-label={t("Label size")} className="w-auto!" value={size} onChange={(e) => choose(e.target.value as Size)}>
            {SIZES.map((one) => (
              <option key={one} value={one}>
                {one.replace("x", " × ")} mm
              </option>
            ))}
          </select>
          <button ref={printButton} type="button" disabled={!labels.length} onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> {t("Print")}
          </button>
          <button type="button" className="quiet" aria-label={t("Close")} onClick={onClose}>
            <X size={16} aria-hidden /> {t("Close")}
          </button>
          {made > 0 && <p className="print-warning">{t.count(made, "{n} product had no barcode: it now has the shop's own, and the till knows it.", "{n} products had no barcode: they now have the shop's own, and the till knows them.")}</p>}
          {found.error && <p className="print-warning">{known(found.error)}</p>}
        </div>
        <div className="shelf-labels">
          {labels.map((label, i) => (
            <section key={i} className={`print-page shelf-label shelf-${size}`} data-label={label.barcode}>
              <div className="shelf-name">
                {label.title}
                {label.variant_title && ` · ${label.variant_title}`}
              </div>
              <div className="shelf-price">{takaPrinted(label.price_paisa)}</div>
              <Barcode text={label.barcode} height={40} module={1} />
            </section>
          ))}
        </div>
      </div>
    </div>,
    document.body,
  )
}
