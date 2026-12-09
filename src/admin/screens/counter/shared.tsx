// What every layout of the till shares: the sale's lines, the box that takes scans and typed codes, the card for a
// barcode nobody has, and the quantity box. How the products are chosen is what differs between the layouts.

import { PackagePlus } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from "react"
import { get, post, type Schemas } from "../../api"
import { toast } from "../../components/ui/kit"
import { num, words as wordsOf } from "../../lang"
import { paisaToTaka, takaToPaisa } from "../../logic/money"
import { deliverTo } from "../../logic/scanner"
import { play } from "../../logic/sound"
import { burstCode, looksLikeBarcode, receiptCode, typedQuantity } from "../../logic/till"

const t = wordsOf("counter")

export type Item = Schemas["CounterItem"]
export type Line = { item: Item; quantity: number; /** off this line, paisa (whole taka) */ off: number }

export const named = (item: { title: string; variant_title?: string | null }) => (item.variant_title ? `${item.title} · ${item.variant_title}` : item.title)

/** The layout's scan box: where a scan that landed in another box is sent. */
export const tillScanBox = () => document.querySelector<HTMLInputElement>("input[data-till-scan]")

export type ScanProps = {
  onAdd: (item: Item, how?: { scanned?: boolean }) => void
  onReceipt: (code: string) => void
  /** Enter in the empty box. */
  onEmptyEnter: () => void
  /** One more or one fewer of the last product added: + and - in the empty box. */
  onStep: (by: 1 | -1) => void
  /** Typing anywhere comes to the box. */
  active: boolean
}

/** The box a code, a barcode or a name goes into, whatever the layout. */
export function useScanBox({ onAdd, onReceipt, onEmptyEnter, onStep, active }: ScanProps) {
  const [typed, setTyped] = useState("")
  const [words, setWords] = useState("")
  const [unknown, setUnknown] = useState("")
  const box = useRef<HTMLInputElement>(null)
  // the serial scanner fills the box itself (it beeps on its own)
  const serial = useRef(false)
  // typing anywhere on the till goes to the scan box (a keyboard-mode scanner types too)
  useEffect(() => {
    if (!active) return
    if (window.matchMedia("(pointer: fine)").matches) box.current?.focus()
    const typing = (event: KeyboardEvent) => {
      const inside = (event.target as HTMLElement | null)?.closest?.("input, textarea, select, dialog, button")
      if (inside || event.metaKey || event.ctrlKey || event.altKey || event.key.length !== 1) return
      box.current?.focus()
    }
    window.addEventListener("keydown", typing)
    return () => window.removeEventListener("keydown", typing)
  }, [active])

  const clear = () => (setTyped(""), setWords(""))

  /** `choose`: the product to add when what was typed is not one product's own code. */
  const scan = async (event: FormEvent, choose?: Item) => {
    event.preventDefault()
    const scanned = serial.current
    serial.current = false
    const text = typed.trim()
    if (!text) return onEmptyEnter()
    const receipt = receiptCode(text)
    if (receipt) {
      setTyped("")
      onReceipt(receipt)
      return
    }
    try {
      const found = await get<Schemas["CounterItems"]>(`/admin/counter/items?q=${encodeURIComponent(text)}`)
      if (found.exact && found.items.length === 1) {
        onAdd(found.items[0]!, { scanned })
        clear()
        return
      }
      if (!found.items.length && looksLikeBarcode(text)) {
        play("error")
        setUnknown(text)
        setTyped("")
        return
      }
      if (choose && found.items.some((item) => item.variant_id === choose.variant_id)) {
        await pick(choose)
        clear()
        return
      }
      setWords(text)
    } catch (problem) {
      play("error")
      toast((problem as Error).message, true)
    }
  }

  /** A product chosen by hand: it takes the unknown barcode first, when one is waiting. */
  const pick = async (item: Item) => {
    if (unknown) {
      try {
        await post("/admin/counter/barcode", { variant_id: item.variant_id, barcode: unknown })
        toast(t("Barcode saved: scanning {code} now finds {item}.", { code: unknown, item: named(item) }))
      } catch (problem) {
        play("error")
        toast((problem as Error).message, true)
      }
      setUnknown("")
    }
    onAdd(item)
  }

  /** What the input needs, whichever way it is drawn. */
  const field = {
    ref: box,
    "data-till-scan": true,
    value: typed,
    onChange: (e: { target: { value: string }; nativeEvent: Event }) => {
      serial.current = !e.nativeEvent.isTrusted
      setTyped(e.target.value)
      if (!e.target.value) setWords("")
    },
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      if (e.key === "Escape") clear()
      else if (!typed && ["+", "=", "-"].includes(e.key)) (e.preventDefault(), onStep(e.key === "-" ? -1 : 1))
    },
  }

  return { typed, words, unknown, setUnknown, clear, scan, pick, field, box }
}

export function UnknownBarcode({ code, onForget, onNewProduct }: { code: string; onForget: () => void; /** Only the owner may add a product. */ onNewProduct?: (barcode: string) => void }) {
  return (
    <div className="card till-unknown" role="status">
      <strong>{t("No product has barcode {code} yet.", { code })}</strong> {t("Tap the product it belongs to: the barcode is saved, so the next scan finds it.")}
      <div className="mt-2 flex flex-wrap gap-2">
        {onNewProduct && (
          <button type="button" onClick={() => (onNewProduct(code), onForget())}>
            <PackagePlus size={16} aria-hidden /> {t("It's a new product")}
          </button>
        )}
        <button type="button" className="quiet" onClick={onForget}>
          {t("Forget this barcode")}
        </button>
      </div>
    </div>
  )
}

/** A small box in a sale line: shows `shown`, and `keep` gets what was typed over it. A scanner that types like a
 * keyboard while the cursor is here must not become that value: its code goes to the till's scan box instead. */
function useLineBox(shown: string, keep: (typed: string) => void) {
  const [typed, setTyped] = useState<string | null>(null)
  const keys = useRef<{ key: string; at: number }[]>([])
  const dropped = useRef(false)
  /** True when something typed was waiting. */
  const settle = () => {
    if (typed === null) return false
    setTyped(null)
    keep(typed)
    return typed !== shown
  }
  return {
    type: "text",
    inputMode: "numeric" as const,
    value: typed ?? shown,
    onFocus: (e: { target: HTMLInputElement }) => {
      dropped.current = false
      keys.current = []
      e.target.select()
    },
    onChange: (e: { target: { value: string } }) => setTyped(e.target.value),
    onBlur: () => void (!dropped.current && settle()),
    onKeyDown: (e: ReactKeyboardEvent<HTMLInputElement>) => {
      const box = e.currentTarget
      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        keys.current.push({ key: e.key, at: e.timeStamp })
        return
      }
      // F2, F4 and F10 act at once and may take this list away: what was typed counts first. Where the payment is
      // already open, the press that changes a line does not also confirm it: the new total is seen first.
      if (/^F\d+$/.test(e.key)) {
        if (settle() && document.querySelector(".till-pay")) (e.preventDefault(), e.stopPropagation())
        return
      }
      if (e.key !== "Enter" && e.key !== "Escape") return
      e.preventDefault()
      // not the till's Enter: it would take the payment
      e.stopPropagation()
      const code = e.key === "Enter" ? burstCode(keys.current) : null
      keys.current = []
      const scan = tillScanBox()
      if (code || e.key === "Escape") {
        // what the scanner typed here is dropped, the line stays as it was
        dropped.current = true
        setTyped(null)
      }
      if (code && scan) deliverTo(scan, code)
      else box.blur()
    },
  }
}

/** The pieces on a line, typed over for a big number. */
export function QuantityBox({ line, onQuantity }: { line: Line; onQuantity: (variant: string, quantity: number) => void }) {
  const max = line.item.available ?? null
  const box = useLineBox(num(line.quantity), (typed) => {
    const said = typedQuantity(typed, max)
    if (said) {
      if (said.capped) toast(max !== null && max < 999 ? t("Only {n} of {item} in stock", { n: max, item: named(line.item) }) : t("999 pieces at most on one line"), true)
      onQuantity(line.item.variant_id, said.quantity)
    } else if (typed.trim()) toast(t("Type a quantity from 1 to 999"), true)
  })
  return <input {...box} className="till-qty" aria-label={t("Quantity of {item}", { item: named(line.item) })} />
}

/** Taka off a line, whole taka and not more than the line. Empty: nothing off. */
export function DiscountBox({ line, onOff }: { line: Line; onOff: (variant: string, off: number) => void }) {
  const box = useLineBox(line.off ? paisaToTaka(line.off) : "", (typed) => {
    const paisa = typed.trim() ? takaToPaisa(typed) : 0
    if (paisa === null || paisa % 100 !== 0 || paisa > line.item.price_paisa * line.quantity) return toast(t("Whole taka, and not more than the line"), true)
    onOff(line.item.variant_id, paisa)
  })
  return <input {...box} className="till-off" placeholder="0" aria-label={t("Discount on this line, taka")} />
}
