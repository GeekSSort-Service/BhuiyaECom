// Running costs: pick what it was, type the amount, save. The month below shows where the money went (spec/08 §2.10).
// `#/expenses?add=1` (the dashboard's Add expense button) brings the kind buttons into view with the first one ready.

import { Boxes, Building2, Lightbulb, Megaphone, MoreHorizontal, Package, Pencil, Receipt, Truck, Users, Wallet, type LucideIcon } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Drawer, Key, Loading, Nothing, PageHead, toast } from "../components/ui/kit"
import { MonthPicker } from "../components/ui/month-picker"
import { dhakaDay } from "../logic/day"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { Field, FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { locale, num, words } from "../lang"

const t = words("expenses")

type Category = Schemas["ExpenseCategory"]
type Entry = Schemas["Expense"]

const KINDS: [Category, string, LucideIcon][] = [
  ["rent", "Rent", Building2],
  ["salaries", "Salaries", Users],
  ["ads", "Ads", Megaphone],
  ["courier", "Courier", Truck],
  ["packaging", "Packaging", Package],
  ["utilities", "Bills", Lightbulb],
  ["payment_fees", "bKash / card fees", Wallet],
  ["stock_purchase_other", "Transport, customs", Boxes],
  ["other", "Other", MoreHorizontal],
]
const kindName = (key: string) => {
  const name = KINDS.find(([k]) => k === key)?.[1]
  return name ? t(name) : key
}

/** Whole taka, as the server insists. */
function amount(typed: string) {
  const paisa = takaToPaisa(typed)
  if (paisa === null || paisa === 0 || paisa % 100 !== 0) throw new Error("Type the amount in whole taka")
  return paisa
}

export function Expenses() {
  const thisMonth = dhakaDay().slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const [only, setOnly] = useState("")
  const [editing, setEditing] = useState<Entry | null>(null)
  const { data, error, again } = useLoad(() => get<Schemas["ExpenseMonth"]>(`/admin/expenses?month=${month}`), [month])
  const shown = data?.expenses.filter((e) => !only || e.category === only) ?? []
  const longest = data?.by_category[0]?.amount_paisa ?? 1

  return (
    <>
      <PageHead title={t("Expenses")} icon={Wallet} sub={t("Money the shop spends to run. Not what you pay for products: that is a purchase.")} />
      <Add
        last={data?.last ?? []}
        onAdded={(day) => {
          if (day.slice(0, 7) === month) again()
          else setMonth(day.slice(0, 7))
        }}
      />

      <div className="row between">
        <h2 className="m-0!">{t("Spent in")}</h2>
        <div className="w-[250px]">
          <MonthPicker
            label={t("Spent in")}
            value={month}
            years={[Number(thisMonth.slice(0, 4)) - 5, Number(thisMonth.slice(0, 4))]}
            // a month still to come has nothing spent in it
            onChange={(chosen) => (setMonth(chosen > thisMonth ? thisMonth : chosen), setOnly(""))}
          />
        </div>
      </div>
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && (
        <>
          {data.expenses.length === 0 && <Nothing icon={Receipt} title={t("Nothing entered for this month yet")} />}
          {data.by_category.length > 0 && (
            <div className="card ui-reset enter">
              <p className="m-0! mb-2! px-2 text-[13px] text-(--tx2)">
                {t.node(data.expenses.length === 1 ? "{amount} spent, {n} payment" : "{amount} spent, {n} payments", {
                  amount: <strong className="text-[20px] text-(--tx) tabular-nums">{takaShown(data.total_paisa)}</strong>,
                  n: num(data.expenses.length),
                })}
              </p>
              {data.by_category.map((kind, i) => (
                <button key={kind.category} type="button" aria-pressed={only === kind.category} onClick={() => setOnly(only === kind.category ? "" : kind.category)} className={cn("block! w-full rounded-[10px] px-2! py-1.5! text-left hover:bg-(--hv)", only === kind.category && "bg-(--acc2)!")}>
                  <span className="flex justify-between gap-3 text-[13px]">
                    <span className="font-medium">{kindName(kind.category)}</span>
                    <span className="tabular-nums">{takaShown(kind.amount_paisa)}</span>
                  </span>
                  <span className="mt-1 block h-2 overflow-hidden rounded-full bg-(--hv)">
                    <span className="grow-bar block h-full rounded-full bg-(--acc)" style={{ width: `${Math.max(1, (kind.amount_paisa / longest) * 100)}%`, animationDelay: `${i * 60}ms` }} />
                  </span>
                </button>
              ))}
            </div>
          )}
          {only && (
            <p className="soft">
              {t("Showing only {kind}.", { kind: kindName(only) })}{" "}
              <button type="button" className="quiet" onClick={() => setOnly("")}>
                {t("Show everything")}
              </button>
            </p>
          )}
          {shown.length > 0 && (
            <div className="card table-card">
              <div className="thead expenses-grid" aria-hidden>
                <span>{t("Paid for")}</span>
                <span>{t("Date")}</span>
                <span>{t("Note")}</span>
                <span className="num">{t("Amount")}</span>
                <span />
              </div>
              {shown.map((entry) => {
                const Icon = KINDS.find(([k]) => k === entry.category)?.[2] ?? Receipt
                const date = new Date(`${entry.spent_on}T00:00:00+06:00`).toLocaleDateString(locale(), { timeZone: "Asia/Dhaka", weekday: "short", day: "numeric", month: "short" })
                return (
                  <div key={entry.id} data-expense={entry.category} className="trow expenses-grid">
                    <span className="flex min-w-0 items-center gap-3">
                      <span className="grid h-9 w-9 flex-none place-items-center rounded-[11px] bg-(--acc2) text-(--acc)">
                        <Icon size={17} aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <strong className="block">{kindName(entry.category)}</strong>
                        <span className="only-narrow block truncate text-[13px] text-(--tx3)">
                          {date}
                          {entry.note && ` · ${entry.note}`}
                        </span>
                      </span>
                    </span>
                    <span className="only-wide text-(--tx2)">{date}</span>
                    <span className="only-wide truncate text-(--tx2)">{entry.note || "—"}</span>
                    <strong className="num">{takaShown(entry.amount_paisa)}</strong>
                    <button type="button" className="quiet px-2.5!" aria-label={t("Correct {kind} of {day}", { kind: kindName(entry.category), day: entry.spent_on })} onClick={() => setEditing(entry)}>
                      <Pencil size={15} aria-hidden />
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}
      {editing && <Edit key={editing.id} entry={editing} onClose={() => setEditing(null)} onChange={again} />}
    </>
  )
}

function Add({ last, onAdded }: { last: Schemas["ExpenseKindTotal"][]; onAdded: (day: string) => void }) {
  const [kind, setKind] = useState<Category | null>(null)
  const [typed, setTyped] = useState("")
  const [day, setDay] = useState(dhakaDay())
  const [note, setNote] = useState("")
  const [more, setMore] = useState(false)
  // the same key until it is saved: pressing again after a lost connection does not write it twice
  const [key, setKey] = useState(newKey)
  const action = useAction(more ? ["amount_paisa", "spent_on", "note"] : ["amount_paisa"])
  const before = last.find((l) => l.category === kind)
  const box = useRef<HTMLInputElement>(null)
  const kinds = useRef<HTMLDivElement>(null)
  // from the dashboard's Add expense button: the kind buttons in view, the first one ready for a tap or a key
  useEffect(() => {
    if (new URLSearchParams(location.hash.split("?")[1] ?? "").get("add") !== "1") return
    kinds.current?.scrollIntoView({ block: "center" })
    kinds.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true })
  }, [])
  // 1 to 9 picks the kind, Escape puts it back, Enter in the box saves
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === "Escape") setKind(null)
      if ((event.target as HTMLElement | null)?.closest?.("input, textarea, select, dialog")) return
      const picked = /^[1-9]$/.test(event.key) ? KINDS[Number(event.key) - 1] : undefined
      if (!picked) return
      event.preventDefault()
      setKind(picked[0])
    }
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  }, [])
  useEffect(() => {
    if (kind && window.matchMedia("(pointer: fine)").matches) box.current?.focus()
  }, [kind])

  const save = (paisa: () => number) =>
    action.run(async () => {
      if (!kind) return
      const body = { spent_on: day, category: kind, amount_paisa: paisa(), note: note.trim() || null, key } satisfies Schemas["NewExpense"]
      await post<Schemas["ExpenseAdded"]>("/admin/expenses", body)
      toast(t("{kind} · {amount} added", { kind: kindName(kind), amount: takaShown(body.amount_paisa) }))
      setKey(newKey())
      setTyped("")
      setNote("")
      setKind(null)
      setMore(false)
      setDay(dhakaDay())
      onAdded(body.spent_on)
    })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void save(() => amount(typed))
  }

  return (
    <form className="card" onSubmit={submit}>
      <h2>{t("1. What did you pay for?")}</h2>
      <div ref={kinds} role="radiogroup" aria-label={t("Kind of expense")} className="ui-reset grid grid-cols-3 gap-2 sm:grid-cols-5">
        {KINDS.map(([value, label, Icon]) => (
          <button key={value} type="button" role="radio" aria-checked={kind === value} onClick={() => setKind(value)} className={cn("relative flex! flex-col items-center gap-1.5 rounded-[12px] border! border-(--bd)! p-2.5! text-center text-[12px] font-medium transition-transform hover:-translate-y-px", kind === value && "border-(--acc)! bg-(--acc2)! ring-2 ring-(--acc2)")}>
            <Icon size={19} className={kind === value ? "text-(--acc)" : "text-(--tx3)"} aria-hidden />
            {t(label)}
            <span className="absolute top-1.5 right-1.5 text-(--tx3)">
              <Key>{KINDS.findIndex(([k]) => k === value) + 1}</Key>
            </span>
          </button>
        ))}
      </div>
      {kind && (
        <div className="enter mt-3">
          <h2>{t("2. How much for {kind}?", { kind: kindName(kind) })}</h2>
          <input ref={box} aria-label={t("Amount in taka")} inputMode="numeric" required placeholder="৳" value={typed} onChange={(e) => setTyped(e.target.value)} className="mb-2 text-[22px]! font-semibold" {...action.box("amount_paisa")} />
          <FieldError of={action} name="amount_paisa" />
          {!more && <p className="soft mt-0">{t("Saved for today.")}</p>}
          {more ? (
            <div className="fields">
              <Field label={t("Day it was paid")}>
                <input type="date" max={dhakaDay()} value={day} onChange={(e) => setDay(e.target.value)} {...action.box("spent_on")} />
                <FieldError of={action} name="spent_on" />
              </Field>
              <Field label={t("Note")}>
                <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} {...action.box("note")} />
                <FieldError of={action} name="note" />
              </Field>
            </div>
          ) : (
            <button type="button" className="quiet" onClick={() => setMore(true)}>
              {t("Another day, or add a note")}
            </button>
          )}
          <Problem text={action.error} />
          <div className="row">
            <button type="submit" disabled={action.busy}>
              {t("Save")} <Key>Enter</Key>
            </button>
            {before && (
              <button type="button" className="quiet" disabled={action.busy} onClick={() => void save(() => before.amount_paisa)}>
                {t("Same as last time · {amount}", { amount: takaShown(before.amount_paisa) })}
              </button>
            )}
          </div>
        </div>
      )}
    </form>
  )
}

function Edit({ entry, onClose, onChange }: { entry: Entry; onClose: () => void; onChange: () => void }) {
  const [day, setDay] = useState(entry.spent_on)
  const [kind, setKind] = useState(entry.category as Category)
  const [typed, setTyped] = useState(paisaToTaka(entry.amount_paisa))
  const [note, setNote] = useState(entry.note ?? "")
  const action = useAction(["spent_on", "category", "amount_paisa", "note"])
  const finish = (words: string) => {
    toast(words)
    onChange()
    onClose()
  }

  const save = (event: FormEvent) => {
    event.preventDefault()
    action.run(async () => {
      await post(`/admin/expenses/${entry.id}`, { spent_on: day, category: kind, amount_paisa: amount(typed), note: note.trim() || null } satisfies Schemas["ExpenseChange"])
      finish(t("Expense corrected"))
    })
  }

  return (
    <Drawer title={t("Correct this expense")} sub={`${kindName(entry.category)} · ${takaShown(entry.amount_paisa)}`} onClose={onClose}>
      <form onSubmit={save}>
        <Field label={t("Day it was paid")}>
          <input type="date" max={dhakaDay()} required value={day} onChange={(e) => setDay(e.target.value)} {...action.box("spent_on")} />
          <FieldError of={action} name="spent_on" />
        </Field>
        <Field label={t("Kind")}>
          <select value={kind} onChange={(e) => setKind(e.target.value as Category)} {...action.box("category")}>
            {KINDS.map(([value, label]) => (
              <option key={value} value={value}>
                {t(label)}
              </option>
            ))}
          </select>
          <FieldError of={action} name="category" />
        </Field>
        <Field label={t("Amount ৳")}>
          <input inputMode="numeric" required value={typed} onChange={(e) => setTyped(e.target.value)} {...action.box("amount_paisa")} />
          <FieldError of={action} name="amount_paisa" />
        </Field>
        <Field label={t("Note")}>
          <input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} {...action.box("note")} />
          <FieldError of={action} name="note" />
        </Field>
        <Problem text={action.error} />
        <div className="row between">
          <button type="submit" disabled={action.busy}>
            {t("Save")}
          </button>
          <Sure label={t("Delete")} ask={t("Tap again: it cannot be brought back")} disabled={action.busy} onYes={() => action.run(async () => (await remove(`/admin/expenses/${entry.id}`), finish(t("Expense deleted"))))} />
        </div>
      </form>
    </Drawer>
  )
}
