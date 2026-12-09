// Tax (spec/08 §2.8): VAT, GST or sales tax. Two questions, answered once: how much, and is it inside the prices.
// Then: what is owed this month, and the products taxed differently.

import { Percent, Plus, Receipt, Scale, Trash2, Wallet } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { get, post, type Schemas } from "../api"
import { Badge, Loading, PageHead, StatTabs, toast } from "../components/ui/kit"
import { cn } from "../lib/utils"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { digits, locale, words } from "../lang"

const t = words("tax")

type Settings = Schemas["TaxSettings"]
type Month = Schemas["TaxMonth"]

/** The usual rate in each country, and what the registration number is called there. */
const COUNTRIES: [string, string, string, number, boolean, string][] = [
  ["bd", "Bangladesh", "VAT", 1500, true, "BIN"],
  ["in", "India", "GST", 1800, true, "GSTIN"],
  ["pk", "Pakistan", "Sales tax", 1800, true, "STRN"],
  ["sa", "Saudi Arabia", "VAT", 1500, true, "VAT number"],
  ["ae", "United Arab Emirates", "VAT", 500, true, "TRN"],
  ["my", "Malaysia", "SST", 1000, true, "SST number"],
  ["sg", "Singapore", "GST", 900, true, "GST number"],
  ["xx", "Another country", "VAT", 0, true, "Tax number"],
]
const country = (code: string) => COUNTRIES.find(([c]) => c === code) ?? COUNTRIES[COUNTRIES.length - 1]!
/** 1500 → "15", 750 → "7.5" */
const rateText = (bp: number) => paisaToTaka(bp)
/** The same, for reading: Bangla digits in Bangla. */
const rateShown = (bp: number) => digits(rateText(bp))
/** What the registration number is called in that country. */
const numberName = (code: string) => t(country(code)[5])
const monthName = (month: string) => new Date(`${month}-01T00:00:00+06:00`).toLocaleDateString(locale(), { month: "long", timeZone: "Asia/Dhaka" })

export function Tax() {
  const { data, error, again } = useLoad(() => get<Schemas["TaxRead"]>("/admin/tax"), [])
  const [editing, setEditing] = useState(false)
  const s = data?.settings

  return (
    <>
      <PageHead title={t("Tax")} icon={Percent} sub={t("VAT, GST or sales tax. Answer two questions once; the website, orders and the dashboard follow.")} />
      <Problem text={error} />
      {!data && !error && <Loading rows={2} />}
      {s && !s.on && !editing && (
        <section className="card">
          <h2 className="m-0!">{t("Does your shop charge VAT or tax?")}</h2>
          <p className="soft mt-0.5! mb-4!">{t("Most small shops do not. If you are registered for VAT, set it up once.")}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="pay-choice chosen">
              <span>
                <strong className="block">{t("No")}</strong>
                <span className="block text-[12.5px] text-(--tx3)">{t("Prices are what customers pay; nothing is added or counted. This is how it is now.")}</span>
              </span>
            </div>
            <button type="button" className="pay-choice quiet items-start! justify-start! text-left!" onClick={() => setEditing(true)}>
              <span>
                <strong className="block">{t("Yes, set it up")}</strong>
                <span className="block text-[12.5px] text-(--tx3)">{t("Choose the rate and whether it is inside your prices.")}</span>
              </span>
            </button>
          </div>
        </section>
      )}
      {s && s.on && !editing && (
        <section className="card flex flex-wrap items-center gap-3">
          <span className="grid h-10 w-10 flex-none place-items-center rounded-[12px] bg-(--acc2) text-(--acc)">
            <Percent size={19} aria-hidden />
          </span>
          <span className="mr-auto min-w-0">
            <strong className="block text-[16px]">
              {s.name} {rateShown(s.rate_bp)}%
            </strong>
            <span className="block text-(--tx2)">
              {s.included ? t("Already inside your prices: customers pay the price shown.") : t("Added on top of your prices at checkout.")}
              {s.number && ` · ${numberName(s.country)} ${s.number}`}
            </span>
          </span>
          <button type="button" className="quiet" onClick={() => setEditing(true)}>
            {t("Change")}
          </button>
        </section>
      )}
      {s && editing && (
        <Setup
          now={s}
          onDone={() => {
            setEditing(false)
            again()
          }}
          onCancel={() => setEditing(false)}
        />
      )}
      {s?.on && data && <Owed name={s.name} now={data.this_month} last={data.last_month} />}
      {s?.on && <OwnRates shopRate={s.rate_bp} name={s.name} />}
    </>
  )
}

function Setup({ now, onDone, onCancel }: { now: Settings; onDone: () => void; onCancel: () => void }) {
  const fresh = !now.on && now.rate_bp === 0
  const [code, setCode] = useState(now.country)
  const [rate, setRate] = useState(fresh ? rateText(country(now.country)[3]) : rateText(now.rate_bp))
  const [included, setIncluded] = useState(now.included)
  const [name, setName] = useState(now.name)
  const [number, setNumber] = useState(now.number)
  const [more, setMore] = useState(!!now.number || now.name !== "VAT")
  const action = useAction(more ? ["rate_bp", "country", "name", "number"] : ["rate_bp", "country"])
  const bp = takaToPaisa(rate)
  const noName = t("Give the tax a name")
  const problem = !rate.trim() ? t("Type the rate") : bp === null || bp <= 0 ? t("Type the rate as a number, like 15 or 7.5") : bp > 5000 ? t("A rate above 50% is not allowed here") : name.trim().length < 2 ? noName : ""
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onCancel()
    window.addEventListener("keydown", esc)
    return () => window.removeEventListener("keydown", esc)
  }, [onCancel])

  const pick = (next: string) => {
    const [, , taxName, usual, inside] = country(next)
    setCode(next)
    setName(taxName)
    if (usual) setRate(rateText(usual))
    setIncluded(inside)
  }
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (problem) return
    action.run(async () => {
      await post("/admin/tax", { on: true, country: code, name: name.trim(), rate_bp: bp, included, number: number.trim() })
      toast(included ? t("{name} {rate}% is on. Prices stay the same; the tax is counted inside them.", { name: name.trim(), rate: digits(rate) }) : t("{name} {rate}% is on. The tax is now added on top at checkout.", { name: name.trim(), rate: digits(rate) }))
      onDone()
    })
  }
  const off = () =>
    action.run(async () => {
      await post("/admin/tax", { on: false, country: code, name: name.trim() || "VAT", rate_bp: now.rate_bp, included: now.included, number: now.number })
      toast(t("The shop charges no tax"))
      onDone()
    })
  // ৳115 at the rate, worked out for the two answers
  const example = bp && bp > 0 ? bp : 1500
  const inside = Math.round((11500 * example) / (10000 + example))
  const onTop = Math.round((11500 * example) / 10000)

  return (
    <form className="card" onSubmit={save}>
      <h3 className="step-title">{t("1. How much is it?")}</h3>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <label className="field">
          <span>{t("Rate (%)")}</span>
          <input autoFocus inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} aria-invalid={(!!rate && !!problem && problem !== noName) || !!action.fields.rate_bp} aria-describedby={action.box("rate_bp")["aria-describedby"]} />
          <FieldError of={action} name="rate_bp" />
        </label>
        <label className="field">
          <span>{t("Usual rate in")}</span>
          <select value={code} onChange={(e) => pick(e.target.value)} {...action.box("country")}>
            {COUNTRIES.map(([c, label]) => (
              <option key={c} value={c}>
                {t(label)}
              </option>
            ))}
          </select>
          <FieldError of={action} name="country" />
        </label>
      </div>
      <h3 className="step-title">{t("2. Is it already inside your prices?")}</h3>
      <div role="radiogroup" aria-label={t("Inside the prices")} className="grid gap-2 sm:grid-cols-2">
        {(
          [
            [true, t("Yes, it is inside the price"), t("A ৳115 product: the customer pays ৳115, of which {part} is {name}.", { part: takaShown(inside), name: name || t("tax") })],
            [false, t("No, add it on top"), t("A ৳115 product: the customer pays {total} (৳115 + {tax}).", { total: takaShown(11500 + onTop), tax: takaShown(onTop) })],
          ] as const
        ).map(([value, label, about]) => (
          <label key={label} className={cn("pay-choice", included === value && "chosen")}>
            <input type="radio" name="included" checked={included === value} onChange={() => setIncluded(value)} />
            <span>
              <strong className="block">{label}</strong>
              <span className="block text-[12.5px] text-(--tx3)">{about}</span>
            </span>
          </label>
        ))}
      </div>
      <p className="soft mt-3!">
        {!more && (
          <button type="button" className="link" onClick={() => setMore(true)}>
            {t("Name on receipts, and your {number}", { number: numberName(code) })}
          </button>
        )}
      </p>
      {more && (
        <div className="grid gap-x-4 sm:grid-cols-2">
          <label className="field">
            <span>{t("Name on receipts")}</span>
            <input maxLength={20} value={name} onChange={(e) => setName(e.target.value)} {...action.box("name")} />
            <FieldError of={action} name="name" />
          </label>
          <label className="field">
            <span>{t("Your {number} (optional)", { number: numberName(code) })}</span>
            <input maxLength={40} value={number} onChange={(e) => setNumber(e.target.value)} {...action.box("number")} />
            <FieldError of={action} name="number" />
          </label>
        </div>
      )}
      {rate && problem && <p className="m-0 mb-2 text-[13px] text-(--bad)">{problem}</p>}
      <Problem text={action.error} />
      <div className="row mb-0!">
        <button type="submit" disabled={!!problem || action.busy}>
          {t("Save")}
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          {t("Cancel")}
        </button>
        {now.on && <Sure label={t("Switch tax off")} ask={t("Tap again: stop charging tax")} disabled={action.busy} onYes={off} />}
      </div>
      <p className="soft mb-0! mt-3!">{t("It counts from the next order. Orders already placed keep the tax they had.")}</p>
    </form>
  )
}

function Owed({ name, now, last }: { name: string; now: Month; last: Month }) {
  const [open, setOpen] = useState(false)
  const row = (label: string, amount: number, strong = false) => (
    <div className={cn("flex justify-between border-t border-(--bd) py-1.5 first:border-t-0", strong && "font-semibold")}>
      <span>{label}</span>
      <span className="tabular-nums">{takaShown(amount)}</span>
    </div>
  )
  return (
    <>
      <StatTabs
        label={t("This month")}
        value={null}
        items={[
          now.credit_paisa > 0
            ? { key: "due", fixed: true, label: t("{name} credit for {month}", { name, month: monthName(now.month) }), count: takaShown(now.credit_paisa), hint: t("more paid than collected"), icon: Scale, tone: "good" }
            : { key: "due", fixed: true, label: t("{name} to pay for {month}", { name, month: monthName(now.month) }), count: takaShown(now.to_pay_paisa), hint: t("so far"), icon: Scale, tone: now.to_pay_paisa > 0 ? "warn" : "plain" },
          { key: "in", fixed: true, label: t("Collected from customers"), count: takaShown(now.collected_paisa), hint: t.count(now.orders, "{n} order", "{n} orders"), icon: Receipt, tone: "plain" },
          { key: "out", fixed: true, label: t("Paid on purchases"), count: takaShown(now.paid_paisa), hint: t("on suppliers' invoices"), icon: Wallet, tone: "plain" },
        ]}
      />
      <details className="more mb-3" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary>{t("Show the working, and last month")}</summary>
        <div className="grid gap-3 sm:grid-cols-2">
          {[now, last].map((m) => (
            <section key={m.month} className="card mb-0!">
              <h2 className="m-0! mb-2!">{monthName(m.month)}</h2>
              {row(t.count(m.orders, "Sales ({n} order)", "Sales ({n} orders)"), m.sales_paisa)}
              {row(t("{name} collected", { name }), m.collected_paisa)}
              {row(t("less {name} paid on purchases", { name }), m.paid_paisa)}
              {m.credit_paisa > 0 ? row(t("Credit to carry forward"), m.credit_paisa, true) : row(t("To pay"), m.to_pay_paisa, true)}
            </section>
          ))}
        </div>
        <p className="soft">{t("For your accountant: orders are counted when placed, cancelled ones left out; purchases by the day they arrived.")}</p>
      </details>
    </>
  )
}

type Found = { id: string; title: string }

function OwnRates({ shopRate, name }: { shopRate: number; name: string }) {
  const list = useLoad(() => get<Schemas["TaxProducts"]>("/admin/tax/products"), [])
  const categories = useLoad(() => get<Schemas["CategoryList"]>("/admin/categories"), [])
  const [typed, setTyped] = useState("")
  const [found, setFound] = useState<Found[]>([])
  const [category, setCategory] = useState("")
  const [categoryRate, setCategoryRate] = useState("0")
  const action = useAction()
  useEffect(() => {
    const words = typed.trim()
    if (words.length < 2) return setFound([])
    const timer = setTimeout(async () => {
      try {
        const data = await get<Schemas["ProductList"]>(`/admin/products?limit=12&q=${encodeURIComponent(words)}`)
        setFound(data.products.map((p) => ({ id: p.id, title: p.title })))
      } catch {
        setFound([])
      }
    }, 200)
    return () => clearTimeout(timer)
  }, [typed])

  const setRate = (product: string, rate: number | null, title: string) =>
    action.run(async () => {
      await post("/admin/tax/products", { product_id: product, rate_bp: rate })
      toast(rate === null ? t("{title}: back to {rate}%", { title, rate: rateShown(shopRate) }) : rate === 0 ? t("{title}: {rate}%, no {name}", { title, rate: rateShown(rate), name }) : t("{title}: {rate}%", { title, rate: rateShown(rate) }))
      setTyped("")
      list.again()
    })
  const setCategoryTo = (rate: number | null) =>
    action.run(async () => {
      const done = await post<Schemas["TaxRateSet"]>("/admin/tax/category", { category_id: category, rate_bp: rate })
      toast(rate === null ? t.count(done.products, "{n} product back to {rate}%", "{n} products back to {rate}%", { rate: rateShown(shopRate) }) : t.count(done.products, "{n} product now at {rate}%", "{n} products now at {rate}%", { rate: rateShown(rate) }))
      list.again()
    })
  const categoryBp = takaToPaisa(categoryRate)

  return (
    <section className="card">
      <h2 className="m-0!">{t("Products with a different rate")}</h2>
      <p className="soft mt-0.5! mb-3!">{list.data?.products.length ? t.count(list.data.products.length, "{n} product differs from the shop's {rate}%.", "{n} products differ from the shop's {rate}%.", { rate: rateShown(shopRate) }) : t("None: everything is {rate}%.", { rate: rateShown(shopRate) })} {t("Exempt goods are 0%.")}</p>
      <div className="relative">
        <input type="search" aria-label={t("Find a product to give its own rate")} placeholder={t("Find a product to give its own rate (it starts at 0%)")} value={typed} onChange={(e) => setTyped(e.target.value)} />
        {found.length > 0 && (
          <ul className="buy-found" role="listbox" aria-label={t("Products found")}>
            {found.map((one) => (
              <li key={one.id}>
                <button type="button" className="ui-reset" onClick={() => setRate(one.id, 0, one.title)}>
                  <Plus size={14} aria-hidden /> <span className="min-w-0 flex-1 truncate font-medium">{one.title}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Problem text={list.error || action.error} />
      {list.data?.products.map((p) => (
        <ProductRate key={p.product_id + p.rate_bp} product={p} name={name} onSet={(rate) => setRate(p.product_id, rate, p.title)} />
      ))}
      <h3 className="step-title">{t("A whole category")}</h3>
      <div className="flex flex-wrap items-end gap-2">
        <label className="field mb-0! min-w-[200px] flex-1">
          <span>{t("Category")}</span>
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">{t("Choose…")}</option>
            {categories.data?.categories
              .filter((c) => !c.parent_id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </select>
        </label>
        <label className="field mb-0! w-[110px]">
          <span>{t("Rate (%)")}</span>
          <input inputMode="decimal" value={categoryRate} onChange={(e) => setCategoryRate(e.target.value)} />
        </label>
        <button type="button" disabled={!category || categoryBp === null || categoryBp > 5000 || action.busy} onClick={() => categoryBp !== null && setCategoryTo(categoryBp)}>
          {t("Apply to every product in it")}
        </button>
        <button type="button" className="quiet" disabled={!category || action.busy} onClick={() => setCategoryTo(null)}>
          {t("Back to the shop's rate")}
        </button>
      </div>
      <p className="soft mb-0! mt-2!">{t("Applies to the products in the category now; products added to it later get the shop's rate.")}</p>
    </section>
  )
}

function ProductRate({ product, name, onSet }: { product: Schemas["TaxProduct"]; name: string; onSet: (rate: number | null) => void }) {
  const [typed, setTyped] = useState(rateText(product.rate_bp))
  const bp = takaToPaisa(typed)
  const save = () => {
    if (bp !== null && bp <= 5000 && bp !== product.rate_bp) onSet(bp)
  }
  return (
    <div className="mt-2 flex items-center gap-3 border-t border-(--bd) pt-2">
      <strong className="min-w-0 flex-1 truncate">{product.title}</strong>
      <input className="w-[80px]!" inputMode="decimal" aria-label={t("Rate of {title} (%)", { title: product.title })} value={typed} onChange={(e) => setTyped(e.target.value)} onBlur={save} onKeyDown={(e) => e.key === "Enter" && save()} />
      <span className="w-[90px] text-[13px] text-(--tx3)">{product.rate_bp === 0 ? <Badge tone="plain">{t("no {name}", { name })}</Badge> : "%"}</span>
      <button type="button" className="quiet px-2.5!" aria-label={t("Put {title} back to the shop's rate", { title: product.title })} onClick={() => onSet(null)}>
        <Trash2 size={15} aria-hidden />
      </button>
    </div>
  )
}
