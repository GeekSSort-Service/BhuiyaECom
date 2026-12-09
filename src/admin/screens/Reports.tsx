// Reports (spec/05 E2, 4.8): the month's books on one page (with profit by product), as Excel or CSV, and every list of
// the shop as a file. The long day-by-day table is folded.

import { CalendarDays, FileSpreadsheet } from "lucide-react"
import { useState } from "react"
import { get, type Schemas } from "../api"
import { FileButtons } from "../components/ui/file-buttons"
import { Loading, Nothing, PageHead } from "../components/ui/kit"
import { MonthPicker } from "../components/ui/month-picker"
import { cn } from "../lib/utils"
import { dhakaDay } from "../logic/day"
import { takaShown } from "../logic/money"
import { Problem, useLoad } from "../ui"
import { locale, num, words } from "../lang"

const t = words("reports")

type Figures = Schemas["ReportFigures"]

const monthName = (month: string) => new Date(`${month}-01T00:00:00+06:00`).toLocaleDateString(locale(), { month: "long", year: "numeric", timeZone: "Asia/Dhaka" })
const dayName = (day: string) => new Date(`${day}T00:00:00+06:00`).toLocaleDateString(locale(), { timeZone: "Asia/Dhaka", weekday: "short", day: "numeric", month: "short" })
// the kinds of running cost, as the server names them
const KINDS: Record<string, string> = {
  rent: "Rent",
  salaries: "Salaries",
  ads: "Ads",
  courier: "Courier",
  packaging: "Packaging",
  utilities: "Utilities",
  payment_fees: "Payment fees",
  stock_purchase_other: "Stock purchase other",
  other: "Other",
}
const kindName = (code: string) => {
  const known = KINDS[code]
  if (known) return t(known)
  const spaced = code.replace(/_/g, " ")
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

type Line = { label: string; paisa?: number; count?: number; /** the count is of orders and counter sales alike */ sales?: boolean; note: string; sub?: boolean; tone?: "good" | "bad" | "warn" }

/** The summary in four groups. Each figure once. */
function groups(f: Figures, supplierDueToday: number): [string, Line[]][] {
  const signed = (paisa: number) => (paisa < 0 ? "bad" : "good")
  return [
    [
      "Sales",
      [
        { label: "Sales", paisa: f.sales_paisa, count: f.orders + f.counter_sales, sales: true, note: "Website orders not cancelled or returned (delivery included), and counter sales.", tone: "good" },
        { label: "of which at the counter", paisa: f.counter_paisa, count: f.counter_sales, sales: true, note: "Less what was brought back. Counted on the day it was sold.", sub: true },
        { label: "of which delivery charges", paisa: f.delivery_paisa, note: "What customers paid for delivery.", sub: true },
        { label: "Returned parcels", paisa: f.returned_paisa, count: f.returned_orders, note: "Sent back by the courier. Not in the sales." },
        { label: "Cancelled orders", count: f.cancelled_orders, note: "Cancelled or refused. Not in the sales." },
      ],
    ],
    [
      "Profit",
      [
        { label: "Sales of products with a cost price", paisa: f.costed_sales_paisa, note: "VAT inside the price and delivery left out." },
        { label: "What those products cost you", paisa: f.cost_paisa, note: "The price you paid to buy them." },
        { label: "Profit on the products", paisa: f.gross_profit_paisa, note: "Running costs are not taken off yet.", tone: signed(f.gross_profit_paisa) },
        { label: "Sales with no cost price", paisa: f.unknown_sales_paisa, note: "Left out of the profit. Add cost prices on the Inventory page.", tone: f.unknown_sales_paisa > 0 ? "warn" : undefined },
        { label: "Running costs (expenses)", paisa: f.expenses_paisa, note: "Rent, salaries, ads and the rest.", tone: "bad" },
        { label: "Goods thrown away", paisa: f.written_off_paisa, note: "Damaged, expired or lost, at cost.", tone: "bad" },
        { label: "Profit after all costs", paisa: f.net_profit_paisa, note: "Profit on the products, minus running costs, minus goods thrown away.", tone: signed(f.net_profit_paisa) },
      ],
    ],
    [
      "VAT",
      [
        { label: "VAT collected from customers", paisa: f.vat_collected_paisa, note: "Part of the sales. It is not your money." },
        { label: "VAT paid when buying stock", paisa: f.vat_paid_paisa, note: "Taken off what you hand over." },
        f.vat_credit_paisa > 0
          ? { label: "VAT credit for next month", paisa: f.vat_credit_paisa, note: "You paid more than you collected: it carries over." }
          : { label: "VAT to hand over", paisa: f.vat_to_pay_paisa, note: "Collected minus paid.", tone: f.vat_to_pay_paisa > 0 ? "warn" : undefined },
      ],
    ],
    [
      "Stock bought",
      [
        { label: "Stock bought from suppliers", paisa: f.purchases_paisa, note: "Every delivery recorded this month." },
        { label: "already paid", paisa: f.purchases_paid_paisa, note: "The part of it you have paid.", sub: true },
        { label: "still owed for it", paisa: f.purchases_owed_paisa, note: "This month's stock not paid for yet.", sub: true, tone: f.purchases_owed_paisa > 0 ? "warn" : undefined },
        { label: "Owed to all suppliers today", paisa: supplierDueToday, note: "Whatever month the goods came in.", tone: supplierDueToday > 0 ? "warn" : undefined },
      ],
    ],
  ]
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const TONE = { good: "text-(--good)", bad: "text-(--bad)", warn: "text-(--warn)" }

export function Reports() {
  const today = dhakaDay()
  const thisMonth = today.slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const { data, error } = useLoad(() => get<Schemas["MonthReport"]>(`/admin/reports/month?month=${month}`), [month])

  return (
    <>
      <PageHead title={t("Reports")} icon={FileSpreadsheet} sub={t("The month's books, and your shop's lists as Excel or CSV files.")} />

      <section className="card">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="m-0! mr-auto">{t("Month report")}</h2>
          <div className="w-[250px]">
            <MonthPicker label={t("Month")} value={month} years={[Number(thisMonth.slice(0, 4)) - 5, Number(thisMonth.slice(0, 4))]} onChange={(chosen) => setMonth(chosen > thisMonth ? thisMonth : chosen)} />
          </div>
          <span className="flex flex-wrap gap-2">
            <FileButtons what={t("the report for {month}", { month: monthName(month) })} fallback={`report-${month}`} path={(format) => `/admin/reports/month/file?month=${month}&format=${format}`} />
          </span>
        </div>
        <p className="soft mt-2! mb-0!">
          {t("Days are Dhaka days. Sales count website orders on the day they were placed, and counter sales on the day they were made. The file has the summary, each day, profit by product, running costs, stock bought and goods thrown away.")}
        </p>
      </section>

      <Problem text={error} />
      {!data && !error && <Loading rows={4} />}
      {data && <MonthBooks report={data} />}

      <Exports month={month} today={today} />
    </>
  )
}

function MonthBooks({ report }: { report: Schemas["MonthReport"] }) {
  const total = report.total
  if (report.days.length === 0) return <Nothing icon={CalendarDays} title={t("Nothing happened in {month}", { month: monthName(report.month) })}>{t("No sales, running costs, stock bought or goods thrown away were recorded.")}</Nothing>
  return (
    <>
      <div className="card table-card enter" aria-label={t("Summary of {month}", { month: monthName(report.month) })}>
        {groups(total, report.supplier_due_today_paisa).map(([title, lines]) => (
          <section key={title}>
            <h3 className="table-day">{t(title)}</h3>
            {lines.map((line) => (
              <div key={line.label} className="trow report-grid">
                <span className={cn("min-w-0", line.sub && "pl-5 text-(--tx2)")}>
                  <strong className={cn("block", line.sub && "font-medium")}>{capital(t(line.label))}</strong>
                  <span className="block text-[12.5px] text-(--tx3)">{t(line.note)}</span>
                </span>
                <span className="num text-(--tx2)">{line.count === undefined ? "" : line.sales ? t.count(line.count, "{n} sale", "{n} sales") : t.count(line.count, "{n} order", "{n} orders")}</span>
                <strong className={cn("num", line.tone && TONE[line.tone])}>{line.paisa !== undefined ? takaShown(line.paisa) : ""}</strong>
              </div>
            ))}
          </section>
        ))}
      </div>

      {report.expenses_by_kind.length > 0 && (
        <div className="card table-card">
          <h3 className="table-day">{t("Running costs by kind")}</h3>
          {report.expenses_by_kind.map((kind) => (
            <div key={kind.category} className="trow report-kind-grid">
              <span>{kindName(kind.category)}</span>
              <span className="num">{takaShown(kind.amount_paisa)}</span>
            </div>
          ))}
        </div>
      )}

      <ProductProfits products={report.products} />

      <details className="more">
        <summary>{t("Each day ({n} days with something in them)", { n: report.days.length })}</summary>
      <div className="card table-card mt-3!">
        <div className="thead report-days-grid" aria-hidden>
          <span>{t("Day")}</span>
          <span className="num">{t("How many")}</span>
          <span className="num">{t("Sales")}</span>
          <span className="num">{t("Returned")}</span>
          <span className="num">{t("Profit on products")}</span>
          <span className="num">{t("Running costs")}</span>
          <span className="num">{t("Thrown away")}</span>
          <span className="num">{t("Stock bought")}</span>
          <span className="num">{t("After all costs")}</span>
        </div>
        {report.days.map(({ date, figures: d }) => (
          <div key={date} className="trow report-days-grid">
            <span className="min-w-0">
              <strong className="block">{dayName(date)}</strong>
              <span className="only-narrow block text-[13px] text-(--tx3)">
                {t.count(d.orders + d.counter_sales, "{n} sale · {amount}", "{n} sales · {amount}", { amount: takaShown(d.sales_paisa) })}
              </span>
            </span>
            <span className="only-wide num">{num(d.orders + d.counter_sales)}</span>
            <span className="only-wide num">{takaShown(d.sales_paisa)}</span>
            <span className="only-wide num">{d.returned_orders ? num(d.returned_orders) : "–"}</span>
            <span className="only-wide num">{takaShown(d.gross_profit_paisa)}</span>
            <span className="only-wide num">{d.expenses_paisa ? takaShown(d.expenses_paisa) : "–"}</span>
            <span className="only-wide num">{d.written_off_paisa ? takaShown(d.written_off_paisa) : "–"}</span>
            <span className="only-wide num">{d.purchases_paisa ? takaShown(d.purchases_paisa) : "–"}</span>
            <strong className={cn("num", d.net_profit_paisa < 0 ? TONE.bad : TONE.good)}>{takaShown(d.net_profit_paisa)}</strong>
          </div>
        ))}
      </div>
      </details>
    </>
  )
}

const FIRST_PRODUCTS = 10

/** Each product's month, the best first and those sold at a loss in red. */
function ProductProfits({ products }: { products: Schemas["ReportProduct"][] }) {
  const [all, setAll] = useState(false)
  if (products.length === 0) return null
  const rows = all ? products : products.slice(0, FIRST_PRODUCTS)
  const losing = products.filter((p) => (p.profit_paisa ?? 0) < 0).length
  return (
    <div className="card table-card">
      <h3 className="table-day">
        {t("Profit by product")}
        {losing > 0 && <span className="ml-2 text-[12.5px] font-medium text-(--bad)">{t.count(losing, "{n} sold at a loss", "{n} sold at a loss")}</span>}
      </h3>
      <div className="thead report-products-grid" aria-hidden>
        <span>{t("Product")}</span>
        <span className="num">{t("Pieces")}</span>
        <span className="num">{t("Sales")}</span>
        <span className="num">{t("Cost")}</span>
        <span className="num">{t("Profit")}</span>
      </div>
      {rows.map((p) => (
        <div key={p.product_id} className="trow report-products-grid">
          <span className="min-w-0">
            <strong className="block truncate">{p.title}</strong>
            <span className="only-narrow block text-[13px] text-(--tx3)">{t.count(p.pieces, "{n} piece · {amount}", "{n} pieces · {amount}", { amount: takaShown(p.sales_paisa) })}</span>
            {p.unknown_pieces > 0 && p.profit_paisa != null && <span className="block text-[12.5px] text-(--warn)">{t.count(p.unknown_pieces, "{n} piece with no cost price left out", "{n} pieces with no cost price left out")}</span>}
          </span>
          <span className="only-wide num">{num(p.pieces)}</span>
          <span className="only-wide num">{takaShown(p.sales_paisa)}</span>
          <span className="only-wide num">{p.cost_paisa == null ? "–" : takaShown(p.cost_paisa)}</span>
          {p.profit_paisa == null ? (
            <span className="num text-[12.5px] text-(--tx3)">{t("No cost price")}</span>
          ) : (
            <strong className={cn("num", p.profit_paisa < 0 ? TONE.bad : TONE.good)}>{takaShown(p.profit_paisa)}</strong>
          )}
        </div>
      ))}
      {products.length > FIRST_PRODUCTS && (
        <div className="trow">
          <button type="button" className="quiet" onClick={() => setAll((on) => !on)}>
            {all ? t("Show fewer") : t("Show all {n} products", { n: products.length })}
          </button>
        </div>
      )}
    </div>
  )
}

const LISTS: { key: string; label: string; hint: string; dated: boolean }[] = [
  { key: "orders", label: "Orders", hint: "Every order placed in the days, whatever became of it, with its products and amounts.", dated: true },
  { key: "stock", label: "Products and stock", hint: "Every product and variant as it is now: prices, cost, stock on the shelf.", dated: false },
  { key: "customers", label: "Customers", hint: "One row per mobile number, from all orders so far.", dated: false },
  { key: "purchases", label: "Purchases", hint: "Stock bought from suppliers in the days.", dated: true },
  { key: "expenses", label: "Expenses", hint: "Running costs paid in the days.", dated: true },
  { key: "history", label: "History", hint: "Who changed what, in the days.", dated: true },
]

function Exports({ month, today }: { month: string; today: string }) {
  const lastOfMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10)
  const [from, setFrom] = useState(`${month}-01`)
  const [to, setTo] = useState(lastOfMonth < today ? lastOfMonth : today)
  const [shownFor, setShownFor] = useState(month)
  // a new month picked above moves the days here too
  if (shownFor !== month) {
    setShownFor(month)
    setFrom(`${month}-01`)
    setTo(lastOfMonth < today ? lastOfMonth : today)
  }
  const problem = !from || !to ? t("Choose both days") : from > to ? t("The first day must not be after the last day") : ""
  const fileDays = `${from}-to-${to}`

  return (
    <section className="card">
      <h2 className="m-0!">{t("Download your data")}</h2>
      <p className="soft mt-0.5! mb-3!">{t("Excel keeps phone numbers and Bangla exactly. A CSV opens anywhere; amounts are taka with two decimals. At most a year at a time.")}</p>
      <div className="grid gap-x-4 sm:grid-cols-[200px_200px]">
        <label className="field">
          <span>{t("From")}</span>
          <input type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="field">
          <span>{t("To")}</span>
          <input type="date" value={to} max={today} onChange={(e) => setTo(e.target.value)} />
        </label>
      </div>
      <Problem text={problem} />
      <div className="table-card mt-2 rounded-[12px] border border-(--bd)">
        {LISTS.map((list) => (
          <div key={list.key} className="trow export-grid">
            <span className="min-w-0">
              <strong className="block">{t(list.label)}</strong>
              <span className="block text-[12.5px] text-(--tx3)">
                {t(list.hint)} {list.dated ? t("({from} to {to})", { from, to }) : ""}
              </span>
            </span>
            {list.dated && problem ? (
              <span className="text-[12.5px] text-(--tx3)">{t("Fix the days first")}</span>
            ) : (
              <FileButtons
                what={t(list.label).toLowerCase()}
                fallback={list.dated ? `${list.key}-${fileDays}` : list.key}
                path={(format) => `/admin/exports/${list.key}?format=${format}${list.dated ? `&from=${from}&to=${to}` : ""}`}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  )
}
