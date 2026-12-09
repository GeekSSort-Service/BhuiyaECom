// A number box that saves itself: on Enter, on leaving it, or on a press of − or +. Enter then moves to the same box of
// the next row, so a shelf can be counted without the mouse (spec/08 §2.3).

import { Check, LoaderCircle, Minus, Plus } from "lucide-react"
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { latestOnly } from "@/admin/logic/saver"
import { cn } from "@/admin/lib/utils"
import { toast } from "./kit"
import { t } from "@/admin/lang"

export function SaveBox({
  label,
  short,
  column,
  value,
  placeholder,
  onSave,
  stepper,
  struck,
}: {
  label: string
  /** The words above the box on a phone, where there are no column headings. */
  short: string
  /** Boxes with the same column name form one column. */
  column: string
  value: string
  placeholder?: string
  /** Throws with words for the person if what was typed cannot be saved. */
  onSave: (typed: string) => Promise<unknown>
  /** − and + beside it, for whole numbers of pieces. */
  stepper?: boolean
  /** An old price, shown crossed out. */
  struck?: boolean
}) {
  const [typed, setTyped] = useState(value)
  const [state, setState] = useState<"" | "saving" | "saved">("")
  const sent = useRef(value)
  const now = useRef({ value, onSave })
  now.current = { value, onSave }
  const [push] = useState(() =>
    latestOnly(
      async (next) => {
        setState("saving")
        await now.current.onSave(next)
        setState("saved")
        setTimeout(() => setState(""), 1500)
      },
      (problem) => {
        setState("")
        sent.current = now.current.value
        setTyped(now.current.value)
        toast(problem.message, true)
      },
    ),
  )
  // the server's value wins, except while this box is still sending its own
  useEffect(() => {
    if (push.busy()) return
    sent.current = value
    setTyped(value)
  }, [value, push])

  const send = (next: string) => {
    if (next.trim() === sent.current) return
    sent.current = next.trim()
    push(next.trim())
  }
  const step = (by: number) => {
    const next = String(Math.max(0, (Number(typed) || 0) + by))
    setTyped(next)
    send(next)
  }
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") setTyped(value)
    if (event.key !== "Enter") return
    event.preventDefault()
    send(typed)
    const boxes = [...document.querySelectorAll<HTMLInputElement>(`input[data-column="${column}"]`)]
    const next = boxes[boxes.indexOf(event.currentTarget) + 1]
    next?.focus()
    next?.select()
  }

  const press = "ui-reset grid! h-10 w-9 flex-none place-items-center text-(--tx2) hover:bg-(--hv) disabled:opacity-35"
  const input = (
    <input
      data-column={column}
      aria-label={label}
      inputMode="decimal"
      value={typed}
      placeholder={placeholder}
      onChange={(e) => setTyped(e.target.value)}
      onBlur={() => send(typed)}
      onKeyDown={keys}
      onFocus={(e) => e.currentTarget.select()}
      className={cn("min-h-10! tabular-nums", stepper ? "min-w-0 rounded-none! border-0! text-center" : "pr-7! text-right", struck && "text-(--tx3)! line-through focus:no-underline")}
    />
  )
  const mark = (
    <span className="pointer-events-none flex w-4 items-center text-(--tx3)" aria-live="polite">
      {state === "saving" && <LoaderCircle size={14} className="animate-spin" aria-label={t("Saving")} />}
      {state === "saved" && <Check size={14} className="text-(--good)" aria-label={t("Saved")} />}
    </span>
  )

  return (
    <div className="min-w-0">
      <span aria-hidden className="mb-0.5 block text-[12px] font-medium text-(--tx3) lg:hidden">{short}</span>
      {stepper ? (
        <div className="flex items-center gap-1">
          <div className="flex min-w-0 flex-1 items-center overflow-hidden rounded-[10px] border border-(--bd2) bg-(--card)">
            <span className="ui-reset contents">
              <button type="button" className={press} aria-label={t("One less: {label}", { label })} disabled={!typed || Number(typed) <= 0} onClick={() => step(-1)}>
                <Minus size={15} aria-hidden />
              </button>
            </span>
            {input}
            <span className="ui-reset contents">
              <button type="button" className={press} aria-label={t("One more: {label}", { label })} onClick={() => step(1)}>
                <Plus size={15} aria-hidden />
              </button>
            </span>
          </div>
          {mark}
        </div>
      ) : (
        <div className="relative">
          {input}
          <span className="absolute top-3 right-2">{mark}</span>
        </div>
      )}
    </div>
  )
}
