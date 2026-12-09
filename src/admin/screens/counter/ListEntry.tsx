// The sale as a typed list, one product per row: a code, barcode or name goes into the box on top (scans too), and
// the quantity and discount are typed in the row. Used by the "typing list" and "one screen" tills, on computers.

import { Minus, Plus, ScanBarcode, Trash2 } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { get, type Schemas } from "../../api"
import { ConnectScanner } from "../../components/connect-scanner"
import { Empty, Key, useKey } from "../../components/ui/kit"
import { words as wordsOf } from "../../lang"
import { takaShown } from "../../logic/money"
import { DiscountBox, named, QuantityBox, UnknownBarcode, useScanBox, type Item, type Line, type ScanProps } from "./shared"

const t = wordsOf("counter")

/** The products that what is being typed could mean, a moment after the typing stops. */
function useSuggestions(typed: string) {
  const [found, setFound] = useState<{ words: string; items: Item[] }>({ words: "", items: [] })
  const words = typed.trim()
  useEffect(() => {
    if (words.length < 2) return
    let late = false
    const timer = setTimeout(() => {
      get<Schemas["CounterItems"]>(`/admin/counter/items?q=${encodeURIComponent(words)}`)
        .then((answer) => !late && setFound({ words, items: answer.items.slice(0, 8) }))
        .catch(() => !late && setFound({ words, items: [] }))
    }, 200)
    return () => {
      late = true
      clearTimeout(timer)
    }
  }, [words])
  // only what answers what is in the box now
  return words.length >= 2 && found.words === words ? found.items : null
}

export function ListEntry({
  lines,
  scans,
  onQuantity,
  onOff,
  onHold,
  onNewProduct,
  keys,
  ...box
}: ScanProps & {
  lines: Line[]
  /** The serial scanner's codes come to the box (not on the payment step). */
  scans: boolean
  onQuantity: (variant: string, quantity: number) => void
  onOff: (variant: string, off: number) => void
  onHold: () => void
  onNewProduct?: (barcode: string) => void
  /** The keys of this till, said under the list. */
  keys: [string, string][]
}) {
  const { typed, unknown, setUnknown, scan, pick, field } = useScanBox(box)
  const suggestions = useSuggestions(typed)
  const [at, setAt] = useState(0)
  useEffect(() => setAt(0), [typed])
  useKey("F3", () => field.ref.current?.focus())
  useKey("F6", () => lines.length > 0 && onHold())

  // one more of a product: its row comes into view
  const list = useRef<HTMLDivElement>(null)
  const had = useRef(new Map<string, number>())
  useEffect(() => {
    const more = lines.filter((l) => l.quantity > (had.current.get(l.item.variant_id) ?? 0))
    had.current = new Map(lines.map((l) => [l.item.variant_id, l.quantity]))
    if (more.length === 1) list.current?.querySelector(`[data-line="${more[0]!.item.variant_id}"]`)?.scrollIntoView({ block: "nearest" })
  }, [lines])

  return (
    <div className="card till-list">
      <div className="till-entry">
        <form onSubmit={(e) => void scan(e, suggestions?.[at])} className="till-scan mb-0!">
          <ScanBarcode size={18} aria-hidden className="text-(--tx3)" />
          <input
            {...field}
            data-scan={scans || undefined}
            aria-label={t("Scan or search")}
            placeholder={t("Code, barcode or name")}
            autoComplete="off"
            onKeyDown={(e) => {
              if (suggestions?.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                e.preventDefault()
                setAt((now) => (now + (e.key === "ArrowDown" ? 1 : suggestions.length - 1)) % suggestions.length)
              } else field.onKeyDown(e)
            }}
          />
          <ConnectScanner />
        </form>
        {suggestions && (
          <ul className="card till-suggest" aria-label={t("Matching products")}>
            {suggestions.length === 0 && <li className="soft px-3 py-2">{t("No product found. Check the spelling, or scan the barcode.")}</li>}
            {suggestions.map((item, n) => {
              const out = item.available !== null && item.available !== undefined && item.available <= 0
              return (
                <li key={item.variant_id}>
                  <button
                    type="button"
                    className={n === at ? "till-suggested" : undefined}
                    disabled={out && !unknown}
                    onClick={() => {
                      void pick(item)
                      field.onChange({ target: { value: "" }, nativeEvent: new Event("input") })
                      field.ref.current?.focus()
                    }}
                  >
                    <span className="min-w-0 flex-1 text-left">{named(item)}</span>
                    <span className="text-(--tx3)">{out ? t("Out of stock") : item.available === null || item.available === undefined ? t("Not counted") : t("{n} in stock", { n: item.available })}</span>
                    <strong className="tabular-nums">{takaShown(item.price_paisa)}</strong>
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
      {unknown && <UnknownBarcode code={unknown} onForget={() => setUnknown("")} onNewProduct={onNewProduct} />}

      <div className="till-row till-row-head" aria-hidden>
        <span>{t("Product")}</span>
        <span className="text-center">{t("Quantity")}</span>
        <span className="num">{t("Discount")}</span>
        <span className="num">{t("Total")}</span>
        <span />
      </div>
      <div ref={list} className="till-rows">
        {lines.length === 0 && <Empty>{t("Nothing yet. Scan, or type a code or a name above and press Enter.")}</Empty>}
        {lines.map((line) => {
          const id = line.item.variant_id
          const max = line.item.available
          return (
            <div key={id} className="till-row" data-line={id}>
              <span className="min-w-0">
                <span className="block font-medium">{named(line.item)}</span>
                <span className="block text-[12.5px] text-(--tx3)">
                  {takaShown(line.item.price_paisa)}
                  {max !== null && max !== undefined && line.quantity >= max && <span className="text-(--warn)"> · {t("all {n} in stock", { n: max })}</span>}
                </span>
              </span>
              <span className="till-steps justify-center">
                <button type="button" className="quiet" aria-label={t("One less")} disabled={line.quantity <= 1} onClick={() => onQuantity(id, line.quantity - 1)}>
                  <Minus size={16} aria-hidden />
                </button>
                <QuantityBox line={line} onQuantity={onQuantity} />
                <button type="button" className="quiet" aria-label={t("One more")} disabled={max !== null && max !== undefined && line.quantity >= max} onClick={() => onQuantity(id, line.quantity + 1)}>
                  <Plus size={16} aria-hidden />
                </button>
              </span>
              <DiscountBox line={line} onOff={onOff} />
              <strong className="num">{takaShown(line.item.price_paisa * line.quantity - line.off)}</strong>
              <button type="button" className="quiet px-2!" aria-label={t("Remove")} onClick={() => onQuantity(id, 0)}>
                <Trash2 size={15} aria-hidden />
              </button>
            </div>
          )
        })}
      </div>
      <p className="till-keys">
        {keys.map(([key, what]) => (
          <span key={key}>
            <Key>{key}</Key> {t(what)}
          </span>
        ))}
      </p>
    </div>
  )
}
