// Discount codes (spec/08 §2.7): a code customers type at checkout takes a percentage or an amount off the products,
// never off delivery. Add one, change how much it takes off, switch it off, delete it. The server works out every
// discount; this screen only shows what it says.

import { Pencil, Ticket } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Badge, Loading, Nothing, PageHead, Segmented, toast } from "../components/ui/kit"
import { datesLine } from "../components/ui/showing"
import { dhakaMinute, fromDhakaMinute } from "../logic/day"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { AutoSales } from "./AutoSales"
import { known, num, words } from "../lang"

const t = words("discounts")

type Code = Schemas["DiscountCode"]
type Kind = "percent" | "fixed"

/** `10% off` or `৳100 off`. */
const takesOff = (code: Code) => (code.kind === "percent" ? t("{percent}% off", { percent: code.percent ?? 0 }) : t("{amount} off", { amount: takaShown(code.amount_paisa ?? 0) }))

/** The code as the server keeps it: capitals, digits and `-`. */
const cleaned = (typed: string) => typed.toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 30)

/** What to send for "takes off", or the words for what is wrong with it. */
function value(kind: Kind, typed: string): { percent?: number; amount_paisa?: number } | string {
  if (!typed.trim()) return t("Type how much it takes off")
  const paisa = takaToPaisa(typed)
  if (paisa === null || paisa < 100 || paisa % 100 !== 0) return t("Type a whole number, 1 or more")
  if (kind === "percent") return paisa > 9000 ? t("A discount of more than 90% is not allowed here") : { percent: paisa / 100 }
  return { amount_paisa: paisa }
}

/** "More options" as typed: start and end (Dhaka time), uses in all, smallest order in taka. All empty: none. */
type Limits = { starts: string; ends: string; uses: string; least: string }
const NO_LIMITS: Limits = { starts: "", ends: "", uses: "", least: "" }

const limitsOf = (code: Code): Limits => ({
  starts: code.starts_at ? dhakaMinute(code.starts_at) : "",
  ends: code.ends_at ? dhakaMinute(code.ends_at) : "",
  uses: code.max_uses ? String(code.max_uses) : "",
  least: code.min_order_paisa ? paisaToTaka(code.min_order_paisa) : "",
})

/** What to send for "More options", or the words for what is wrong with it. */
function limitsValue(limits: Limits): Schemas["DiscountOptions"] | string {
  if (limits.starts && limits.ends && limits.ends <= limits.starts) return t("The end must be after the start")
  const uses = limits.uses.trim()
  if (uses && !/^\d{1,7}$/.test(uses)) return t("Type how many times it can be used, at least 1")
  if (uses && Number(uses) < 1) return t("Type how many times it can be used, at least 1")
  const least = limits.least.trim() ? takaToPaisa(limits.least) : null
  if (limits.least.trim() && (least === null || least < 100 || least % 100 !== 0)) return t("Type the smallest order in whole taka")
  return {
    starts_at: fromDhakaMinute(limits.starts),
    ends_at: fromDhakaMinute(limits.ends),
    max_uses: uses ? Number(uses) : null,
    min_order_paisa: least,
  }
}

const hasLimits = (limits: Limits) => Object.values(limits).some((v) => v.trim() !== "")

/** "until 31 Dec · 37 of 100 left · orders from ৳500"; empty for a code without limits. */
function limitsLine(code: Code) {
  const parts: string[] = []
  if (code.starts_at || code.ends_at) parts.push(datesLine(code.starts_at, code.ends_at))
  if (code.max_uses) parts.push(t("{left} of {all} left", { left: code.uses_left ?? 0, all: code.max_uses }))
  if (code.min_order_paisa) parts.push(t("orders from {amount}", { amount: takaShown(code.min_order_paisa) }))
  return parts.join(" · ")
}

const STATE: Record<string, [string, "warn" | "bad" | "plain"]> = {
  scheduled: ["Starts later", "warn"],
  ended: ["Ended", "bad"],
  used_up: ["Used up", "bad"],
}

/** The rare limits of a code, folded away: most codes need none. */
function MoreOptions({ limits, onLimits, of }: { limits: Limits; onLimits: (limits: Limits) => void; of: ReturnType<typeof useAction> }) {
  const set = (name: keyof Limits) => (e: { target: { value: string } }) => onLimits({ ...limits, [name]: e.target.value })
  return (
    <details className="basis-full" open={hasLimits(limits)}>
      <summary className="cursor-pointer py-2 font-medium">{t("More options: dates, a use limit, a smallest order")}</summary>
      <div className="flex flex-wrap items-end gap-3">
        <label className="field mb-0!">
          <span>{t("Starts (empty: now)")}</span>
          <input type="datetime-local" value={limits.starts} onChange={set("starts")} {...of.box("starts_at")} />
          <FieldError of={of} name="starts_at" />
        </label>
        <label className="field mb-0!">
          <span>{t("Ends (empty: never)")}</span>
          <input type="datetime-local" value={limits.ends} min={limits.starts || undefined} onChange={set("ends")} {...of.box("ends_at")} />
          <FieldError of={of} name="ends_at" />
        </label>
        <label className="field mb-0! w-[150px]">
          <span>{t("Uses in all (empty: any)")}</span>
          <input inputMode="numeric" value={limits.uses} placeholder="100" onChange={set("uses")} {...of.box("max_uses")} />
          <FieldError of={of} name="max_uses" />
        </label>
        <label className="field mb-0! w-[170px]">
          <span>{t("Smallest order, ৳ (empty: any)")}</span>
          <input inputMode="numeric" value={limits.least} placeholder="500" onChange={set("least")} {...of.box("min_order_paisa")} />
          <FieldError of={of} name="min_order_paisa" />
        </label>
      </div>
      <p className="soft mb-0! mt-2!">{t("Bangladesh time. The smallest order counts the products, before delivery. A use is not given back when an order is cancelled.")}</p>
    </details>
  )
}

export function Discounts() {
  const [tab, setTab] = useState<"codes" | "sales">("codes")
  return (
    <>
      <PageHead
        title={t("Discount codes")}
        icon={Ticket}
        sub={
          tab === "codes"
            ? t("Codes customers type at checkout. Each takes a percentage or an amount off the products, never off delivery.")
            : t("Prices that drop by themselves for a while, without a code: the whole shop, a category or chosen products.")
        }
      />
      <div className="mb-3">
        <Segmented
          label={t("Codes or automatic sales")}
          value={tab}
          onChange={setTab}
          options={[
            ["codes", t("Codes")],
            ["sales", t("Automatic sales")],
          ]}
        />
      </div>
      {tab === "codes" ? <Codes /> : <AutoSales />}
    </>
  )
}

function Codes() {
  const { data, error, again } = useLoad(() => get<Schemas["DiscountCodes"]>("/admin/discounts"), [])
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <>
      <Add existing={data?.discounts ?? []} onAdded={again} />
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && data.discounts.length === 0 && (
        <Nothing icon={Ticket} title={t("No discount codes yet")}>
          {t("Add one above, then tell customers the code.")}
        </Nothing>
      )}
      {data && data.discounts.length > 0 && (
        <div className="card table-card">
          <div className="thead discounts-grid" aria-hidden>
            <span>{t("Code")}</span>
            <span>{t("Takes off")}</span>
            <span className="num">{t("Orders")}</span>
            <span className="num">{t("Given")}</span>
            <span>{t("On")}</span>
            <span />
          </div>
          {data.discounts.map((code) =>
            editing === code.id ? (
              <Edit key={code.id} code={code} onClose={() => setEditing(null)} onChanged={again} />
            ) : (
              <Row key={code.id} code={code} onEdit={() => setEditing(code.id)} onChanged={again} />
            ),
          )}
        </div>
      )}
      <p className="soft">
        {t("A changed or switched-off code counts from the next order; orders already placed keep their discount. One code per order. Loyalty vouchers (KCL-…) are on the Loyalty page.")}
      </p>
    </>
  )
}

function Add({ existing, onAdded }: { existing: Code[]; onAdded: () => void }) {
  const [code, setCode] = useState("")
  const [typed, setTyped] = useState("")
  const [kind, setKind] = useState<Kind>("percent")
  const [limits, setLimits] = useState<Limits>(NO_LIMITS)
  // the same key until it is saved: pressing again after a lost connection does not make it twice
  const [key, setKey] = useState(newKey)
  const action = useAction(["code", "percent", "amount_paisa", "starts_at", "ends_at", "max_uses", "min_order_paisa"])
  const off = kind === "percent" ? "percent" : "amount_paisa"
  const clean = cleaned(code)
  const amount = value(kind, typed)
  const options = limitsValue(limits)
  const problem =
    clean.length < 3
      ? t("The code needs at least 3 letters or numbers")
      : existing.some((c) => c.code === clean)
        ? t("This code already exists")
        : typeof amount === "string"
          ? amount
          : typeof options === "string"
            ? options
            : ""

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (problem || typeof amount === "string" || typeof options === "string") return
    action.run(async () => {
      const body = { code: clean, kind, key, ...amount, ...(hasLimits(limits) && { options }) } satisfies Schemas["NewDiscount"]
      const made = await post<Schemas["DiscountAdded"]>("/admin/discounts", body)
      toast(t("Code {code} is live: {off} the products in the bag.", { code: made.discount.code, off: takesOff(made.discount) }))
      setKey(newKey())
      setCode("")
      setTyped("")
      setLimits(NO_LIMITS)
      onAdded()
    })
  }

  return (
    <form className="card" onSubmit={save}>
      <h2 className="m-0! mb-3!">{t("New code")}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="field mb-0! min-w-[200px] flex-1">
          <span>{t("Code")}</span>
          <input value={code} maxLength={40} placeholder="EID10" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCode(e.target.value)} {...action.box("code")} />
          <FieldError of={action} name="code" />
        </label>
        <label className="field mb-0! w-[130px]">
          <span>{t("Takes off")}</span>
          <input inputMode="numeric" value={typed} placeholder={kind === "percent" ? "10" : "100"} onChange={(e) => setTyped(e.target.value)} {...action.box(off)} />
          <FieldError of={action} name={off} />
        </label>
        <KindChoice name="new-kind" kind={kind} onKind={setKind} />
        <button type="submit" disabled={!!problem || action.busy}>
          {t("Add code")}
        </button>
        <MoreOptions limits={limits} onLimits={setLimits} of={action} />
      </div>
      {(code || typed) && problem && <p className="m-0 mt-2 text-[13px] text-(--bad)">{problem}</p>}
      {code && clean !== code.trim() && !problem && <p className="soft mb-0! mt-2!">{t("Saved as {code}", { code: clean })}</p>}
      <Problem text={action.error} />
    </form>
  )
}

function KindChoice({ name, kind, onKind }: { name: string; kind: Kind; onKind: (kind: Kind) => void }) {
  return (
    <div role="radiogroup" aria-label={t("Percent or taka")} className="flex gap-2">
      {(
        [
          ["percent", "% off"],
          ["fixed", "৳ off"],
        ] as const
      ).map(([value, label]) => (
        <label key={value} className={cn("pay-choice items-center! py-2!", kind === value && "chosen")}>
          <input type="radio" name={name} checked={kind === value} onChange={() => onKind(value)} />
          <span className="font-medium">{t(label)}</span>
        </label>
      ))}
    </div>
  )
}

function Row({ code, onEdit, onChanged }: { code: Code; onEdit: () => void; onChanged: () => void }) {
  const action = useAction()
  const toggle = () =>
    action.run(async () => {
      await post<Schemas["DiscountOne"]>(`/admin/discounts/${code.id}`, { active: !code.active } satisfies Schemas["DiscountChange"])
      toast(code.active ? t("Code {code} is off: customers can no longer use it.", { code: code.code }) : t("Code {code} is on again.", { code: code.code }))
      onChanged()
    })
  const limits = limitsLine(code)
  const state = STATE[code.state]
  return (
    <div className="trow discounts-grid" data-code={code.code}>
      <span className="min-w-0">
        <strong className="block truncate font-mono tracking-wide">
          {code.code} {state && <Badge tone={state[1]}>{t(state[0])}</Badge>}
        </strong>
        {limits && <span className="block text-[13px] text-(--tx3)">{limits}</span>}
        <span className="only-narrow block text-[13px] text-(--tx3)">
          {t.count(code.used, "{off} · {n} order · {given} given", "{off} · {n} orders · {given} given", { off: takesOff(code), given: takaShown(code.given_paisa) })}
        </span>
        {action.error && <span className="block text-[13px] text-(--bad)">{known(action.error)}</span>}
      </span>
      <span className="only-wide">{takesOff(code)}</span>
      <span className="only-wide num">{num(code.used)}</span>
      <span className="only-wide num">{takaShown(code.given_paisa)}</span>
      <span className="ui-reset">
        <button
          type="button"
          role="switch"
          aria-checked={code.active}
          aria-label={t("{code} on", { code: code.code })}
          disabled={action.busy}
          onClick={toggle}
          className={cn("relative block h-[24px] w-[42px] rounded-full bg-(--bd2) transition-colors", code.active && "bg-(--good)")}
        >
          <span className={cn("absolute top-[3px] left-[3px] h-[18px] w-[18px] rounded-full bg-white shadow transition-all", code.active && "left-[21px]")} />
        </button>
      </span>
      <span className="flex justify-end gap-1">
        <button type="button" className="quiet px-2.5!" aria-label={t("Change {code}", { code: code.code })} onClick={onEdit}>
          <Pencil size={15} aria-hidden />
        </button>
      </span>
    </div>
  )
}

function Edit({ code, onClose, onChanged }: { code: Code; onClose: () => void; onChanged: () => void }) {
  const [kind, setKind] = useState<Kind>(code.kind === "fixed" ? "fixed" : "percent")
  const [typed, setTyped] = useState(code.kind === "fixed" ? paisaToTaka(code.amount_paisa ?? 0) : String(code.percent ?? ""))
  const [limits, setLimits] = useState<Limits>(() => limitsOf(code))
  const action = useAction(["percent", "amount_paisa", "starts_at", "ends_at", "max_uses", "min_order_paisa"])
  const off = kind === "percent" ? "percent" : "amount_paisa"
  const amount = value(kind, typed)
  const options = limitsValue(limits)
  const problem = typeof amount === "string" ? amount : typeof options === "string" ? options : ""
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", esc)
    return () => window.removeEventListener("keydown", esc)
  }, [onClose])

  const drop = () =>
    action.run(async () => {
      await remove(`/admin/discounts/${code.id}`)
      toast(t("Code {code} deleted. Customers can no longer use it; placed orders keep their discount.", { code: code.code }))
      onClose()
      onChanged()
    })

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (typeof amount === "string" || typeof options === "string") return
    action.run(async () => {
      const done = await post<Schemas["DiscountOne"]>(`/admin/discounts/${code.id}`, { kind, ...amount, options } satisfies Schemas["DiscountChange"])
      toast(t("Code changed: new orders get {off}.", { off: takesOff(done.discount) }))
      onClose()
      onChanged()
    })
  }

  return (
    <form className="trow flex! flex-wrap items-end gap-3" onSubmit={save}>
      <strong className="mr-2 self-center font-mono tracking-wide">{code.code}</strong>
      <label className="field mb-0! w-[120px]">
        <span>{t("Takes off")}</span>
        <input autoFocus inputMode="numeric" value={typed} onChange={(e) => setTyped(e.target.value)} {...action.box(off)} />
        <FieldError of={action} name={off} />
      </label>
      <KindChoice name={`kind-${code.id}`} kind={kind} onKind={setKind} />
      <button type="submit" disabled={!!problem || action.busy}>
        {t("Save")}
      </button>
      <button type="button" className="quiet" onClick={onClose}>
        {t("Cancel")}
      </button>
      <span className="ml-auto">
        <Sure label={t("Delete")} name={t("Delete the code {code}", { code: code.code })} ask={t("Delete?")} disabled={action.busy} onYes={drop} />
      </span>
      <MoreOptions limits={limits} onLimits={setLimits} of={action} />
      {typed && problem && <span className="basis-full text-[13px] text-(--bad)">{problem}</span>}
      <span className="basis-full">
        <Problem text={action.error} />
      </span>
    </form>
  )
}
