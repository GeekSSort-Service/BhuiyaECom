// Earlier counter sales, for the owner: the days chosen (the last 30 to start), or a search through all of them by
// receipt number, mobile number or name. From a sale: print its receipt again, or take a return at the till.

import { ArrowLeft, Receipt, RotateCcw, ScrollText } from "lucide-react"
import { useState } from "react"
import { get, type Schemas } from "../api"
import { Loading, Nothing, PageHead, Pager, Search } from "../components/ui/kit"
import { cn } from "../lib/utils"
import { takaShown } from "../logic/money"
import { Problem, useLoad } from "../ui"
import { when, words } from "../lang"
import { openReceipt } from "./Receipt"

const t = words("counter")

const PAGE = 50
const PAID = [
  ["cash_paisa", "Cash"],
  ["bkash_paisa", "bKash"],
  ["card_paisa", "Card"],
  ["due_paisa", "Credit"],
] as const

const dayTime = (at: string) => when(at, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })

/** `Cash`, or each part with its amount when it was paid in more than one way. */
function paidBy(sale: Schemas["PastSale"]) {
  const parts = PAID.filter(([key]) => sale[key] > 0)
  if (parts.length === 1) return t(parts[0]![1])
  return parts.map(([key, label]) => `${t(label)} ${takaShown(sale[key])}`).join(" + ")
}

export function PastSales() {
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [typed, setTyped] = useState("")
  const [offset, setOffset] = useState(0)

  const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
  for (const [name, value] of Object.entries({ q: typed, from, to })) if (value) query.set(name, value)
  const { data, error } = useLoad(() => get<Schemas["PastSales"]>(`/admin/counter-sales?${query}`), [typed, from, to, offset])

  /** Every change starts from the first page. */
  const change = (set: (value: string) => void) => (value: string) => {
    set(value)
    setOffset(0)
  }

  return (
    <>
      <PageHead title={t("Earlier sales")} icon={ScrollText} sub={t("Every counter sale: find one, print its receipt again or take a return.")}>
        <a className="button quiet no-underline" href="#/counter">
          <ArrowLeft size={16} aria-hidden /> {t("Back to the till")}
        </a>
      </PageHead>

      <div className="row">
        <Search label={t("Receipt, mobile number or name")} onSearch={change(setTyped)} />
      </div>
      {/* a search looks through every day, so the days are not asked for then */}
      {!data?.searched && (
        <div className="fields mb-2">
          <label className="field mb-0!">
            <span>{t("From")}</span>
            <input type="date" value={from || (data?.from ?? "")} max={to || data?.to} onChange={(e) => change(setFrom)(e.target.value)} />
          </label>
          <label className="field mb-0!">
            <span>{t("To")}</span>
            <input type="date" value={to || (data?.to ?? "")} min={from || data?.from} onChange={(e) => change(setTo)(e.target.value)} />
          </label>
        </div>
      )}

      <Problem text={error} />
      {!data && !error && <Loading />}
      {data && (
        <p className="past-total" role="status">
          {data.searched && <span className="soft">{t("Searched every day")} · </span>}
          <strong>{t.count(data.count, "{n} sale · {amount}", "{n} sales · {amount}", { amount: takaShown(data.total_paisa) })}</strong>
        </p>
      )}
      {data && data.sales.length === 0 && <Nothing icon={ScrollText} title={data.searched ? t("Nothing found for that") : t("No sales in these days")} />}
      {data && data.sales.length > 0 && (
        <div className="card table-card enter">
          <div className="thead past-grid" aria-hidden>
            <span>{t("Receipt")}</span>
            <span>{t("What was sold")}</span>
            <span>{t("Customer")}</span>
            <span>{t("Paid by")}</span>
            <span className="num">{t("Total")}</span>
            <span />
          </div>
          {data.sales.map((sale) => (
            <div key={sale.id} className="trow past-grid" data-receipt={sale.receipt}>
              <span className="min-w-0">
                <strong className="block">{sale.receipt}</strong>
                <span className="block text-[12.5px] text-(--tx3)">{dayTime(sale.created_at)}</span>
              </span>
              <span className="min-w-0 max-lg:order-last max-lg:col-span-full">
                <span className="block lg:truncate" title={sale.items}>
                  {sale.items}
                </span>
                <span className="only-narrow block text-[12.5px] text-(--tx3)">{[sale.name, sale.phone, paidBy(sale)].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="only-wide min-w-0">
                <span className="block truncate">{sale.name ?? sale.phone ?? "—"}</span>
                {sale.name && <span className="block text-[12.5px] text-(--tx3)">{sale.phone}</span>}
              </span>
              <span className="only-wide min-w-0">
                {/* not a Badge: it capitalises the first letter, and "bKash" keeps its small b */}
                <span className={cn("text-[13px]", sale.due_paisa > 0 ? "font-semibold text-(--warn)" : "text-(--tx2)")}>{paidBy(sale)}</span>
              </span>
              <span className="num">
                <strong className="block">{takaShown(sale.total_paisa)}</strong>
                {sale.returned_paisa > 0 && <span className="block text-[12.5px] text-(--bad)">{t("returned {amount}", { amount: takaShown(sale.returned_paisa) })}</span>}
              </span>
              <span className="flex justify-end gap-1">
                <a className="button quiet px-2! no-underline" aria-label={t("Return on {receipt}", { receipt: sale.receipt })} href={`#/counter?return=${sale.receipt}`}>
                  <RotateCcw size={15} aria-hidden />
                </a>
                <button type="button" className="quiet px-2!" aria-label={t("Print the receipt of {receipt}", { receipt: sale.receipt })} onClick={() => openReceipt(sale.id)}>
                  <Receipt size={15} aria-hidden />
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
    </>
  )
}
