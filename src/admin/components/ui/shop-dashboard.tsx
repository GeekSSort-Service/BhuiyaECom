// The owner's dashboard: figures with the change against the period before, a chart with the earlier period dashed
// behind it (sales stacked: the website under the counter), best sellers and the latest orders. Folded under "More":
// the order rates, products not selling, order outcomes and a calendar of orders.
//
// Adapted from the "Creator Dashboard" component the owner gave. Every number here comes from the server; the original's
// made-up data, live feed, traffic sources, payout and pop-up were taken out.

import * as React from "react"
import type { Schemas } from "@/admin/api"
import { Empty, Panel, Segmented } from "@/admin/components/ui/kit"
import { buckets, calendar, change, habits, rates, utc, type Day, type Measure, type Rate } from "@/admin/logic/dashboard"
import { cn } from "@/admin/lib/utils"
import { takaShown } from "@/admin/logic/money"
import { digits, locale, when, words } from "@/admin/lang"

const t = words("dashboard")

export type Figures = Schemas["Dashboard"]

export type ShopDashboardProps = {
  figures: Figures
  /** The range asked for, in days. */
  days: number
  onDays: (days: number) => void
  className?: string
}

const RANGES = [
  { days: 7, label: "7D", words: "7 days", bucket: 1 },
  { days: 30, label: "30D", words: "30 days", bucket: 1 },
  { days: 90, label: "90D", words: "90 days", bucket: 3 },
  { days: 364, label: "12M", words: "12 months", bucket: 7 },
]

const MEASURES: { id: "sales_paisa" | "orders"; label: string; key: "sales_paisa" | "orders" }[] = [
  { id: "sales_paisa", label: "Sales", key: "sales_paisa" },
  { id: "orders", label: "Orders and counter sales", key: "orders" },
]

const OUTCOMES = [
  ["pending", "Waiting to confirm"],
  ["confirmed", "Confirmed"],
  ["booked", "Booked with courier"],
  ["in_transit", "On the way"],
  ["delivered", "Delivered"],
  ["returned", "Returned"],
  ["cancelled", "Cancelled"],
] as const
/** Shown even when none, because they can happen today. The others appear once there are some. */
const ALWAYS = ["pending", "confirmed", "cancelled"]

// lakh commas, like the money: 1,02,640 (in Bangla ১,০২,৬৪০)
const count = (n: number) => digits(n.toLocaleString("en-IN"))
/** How a figure moved, for reading: `50.0%` or `new`. */
const moveText = (text: string) => (text === "new" ? t("new") : digits(text))
const shown = (measure: Measure, n: number) => (measure === "orders" || measure === "pieces" ? count(n) : takaShown(n))
const dayLabel = (date: string, long = false) =>
  utc(date).toLocaleDateString(locale(), { timeZone: "UTC", day: "numeric", month: "short", ...(long ? { weekday: "short" } : {}) })
const timeInDhaka = (at: string) => when(at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

const css = `
@keyframes sd-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes sd-draw{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}
@keyframes sd-grow{from{transform:scaleX(0)}to{transform:scaleX(1)}}
.sd .sd-in{animation:sd-in .4s cubic-bezier(.2,.8,.2,1) both}
.sd .sd-grow{transform-origin:0 50%;animation:sd-grow .7s cubic-bezier(.2,.8,.2,1) both}
`

export function ShopDashboard({ figures, days, onDays, className }: ShopDashboardProps) {
  const [measure, setMeasure] = React.useState<"sales_paisa" | "orders">("sales_paisa")

  // what the figures on screen are for; `days` may already be asking for another range
  const range = RANGES.find((r) => r.days === figures.days) ?? RANGES[1]!
  const chart = buckets(figures.daily, range.days, range.bucket, measure)
  // sales are stacked: the website's part drawn under the counter's
  const website = measure === "sales_paisa" ? buckets(figures.daily, range.days, range.bucket, "website_paisa").current : null
  const label = MEASURES.find((m) => m.id === measure)!.label
  const { current, previous } = figures

  const { range: earned, expenses_paisa, written_off_paisa, net_paisa } = figures.profit
  const tile = "min-w-0 rounded-[14px] border border-(--bd) bg-(--card) p-3.5 text-left shadow-(--shadow)"
  const big = "mt-1 block truncate text-[20px] font-semibold tracking-[-0.02em] tabular-nums sm:text-[23px]"
  const small = "mt-1 block text-[12px] text-(--tx3)"

  return (
    <section aria-label={t("Over time")} className={cn("sd ui-reset", className)}>
      <style>{css}</style>

      <div className="mt-5 mb-2 flex flex-wrap items-center gap-3">
        <h2 className="m-0! mr-auto!">{t("The last {period}", { period: t(range.words) })}</h2>
        <Segmented label={t("Range")} value={days} onChange={onDays} options={RANGES.map((r) => [r.days, t(r.label)] as const)} />
      </div>

      <div className="grid gap-3">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
          {MEASURES.map((m) => (
            <button key={m.id} type="button" aria-pressed={measure === m.id} onClick={() => setMeasure(m.id)} className={cn(tile, "sd-in", measure === m.id && "border-(--acc) ring-3 ring-(--acc2)")}>
              <span className="block text-[12px] font-medium text-(--tx2)">{t(m.label)}</span>
              <span className={big}>{shown(m.id, current[m.key])}</span>
              <Delta current={current[m.key]} previous={previous[m.key]} />
            </button>
          ))}
          <div className={tile}>
            <span className="block text-[12px] font-medium text-(--tx2)">{t("Average order")}</span>
            <span className={big}>{takaShown(current.average_order_paisa)}</span>
            <Delta current={current.average_order_paisa} previous={previous.average_order_paisa} />
          </div>
          <div className={tile}>
            <span className="block text-[12px] font-medium text-(--tx2)">{t("Profit on items")}</span>
            <span className={big}>{takaShown(earned.profit_paisa)}</span>
            <span className={small}>
              {t("{sales} items − {cost} cost", { sales: takaShown(earned.sales_paisa), cost: takaShown(earned.cost_paisa) })}
              {earned.unknown_pieces > 0 && `, ${t("{n} without cost left out", { n: earned.unknown_pieces })}`}
            </span>
          </div>
          <div className={tile}>
            <span className="block text-[12px] font-medium text-(--tx2)">{t("Cash collected")}</span>
            <span className={big}>{takaShown(figures.collected.paisa)}</span>
            <span className={small}>
              {t.count(figures.collected.orders, "{n} order delivered, cash on delivery", "{n} orders delivered, cash on delivery")}
            </span>
          </div>
          <a href="#/expenses" className={cn(tile, "hover:bg-(--card2)")}>
            <span className="block text-[12px] font-medium text-(--tx2)">{t("Expenses")}</span>
            <span className={big}>{takaShown(expenses_paisa)}</span>
            <span className={small}>{written_off_paisa > 0 ? t("and {amount} written off", { amount: takaShown(written_off_paisa) }) : t("rent, salaries, ads…")}</span>
          </a>
          <div className={tile}>
            <span className="block text-[12px] font-medium text-(--tx2)">{t("Net profit")}</span>
            <span className={cn(big, net_paisa < 0 ? "text-(--bad)" : "text-(--good)")}>{takaShown(net_paisa)}</span>
            <span className={small}>{t("profit − expenses − written off")}</span>
          </div>
        </div>

        <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
          <Panel>
            <div className="flex flex-wrap items-center gap-3 px-5 pt-4">
              <div className="mr-auto">
                <div className="text-[13px] font-semibold">{t(label === "Sales" ? "Sales over time" : "Orders and counter sales over time")}</div>
                <div className="text-[12px] text-(--tx3)">{range.bucket > 1 ? t("{n} days to a point", { n: range.bucket }) : t("Day by day")}</div>
              </div>
              <span className="flex flex-wrap items-center gap-3 text-[12px] text-(--tx2)">
                {website && (
                  <>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-(--acc)" aria-hidden />
                      {t("Website")}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-(--acc2) ring-1 ring-(--acc)" aria-hidden />
                      {t("Counter")}
                    </span>
                  </>
                )}
                <span className="flex items-center gap-1.5">
                  <span className="w-3 border-t-2 border-dashed border-(--tx3)" aria-hidden />
                  {t("Before")}
                </span>
              </span>
            </div>
            <MainChart key={`${range.days}${measure}`} measure={measure} current={chart.current} website={website} previous={chart.previous} dates={chart.dates} />
          </Panel>

          <Panel title={t("Latest orders")} sub={t("Newest first")}>
            <div className="flex flex-col px-3 pb-3">
              {figures.latest.length === 0 && <Empty>{t("No orders yet.")}</Empty>}
              {figures.latest.map((order) => (
                <a key={order.id} href={`#/orders/${order.id}`} className="flex items-center gap-3 rounded-[10px] px-2 py-2 hover:bg-(--hv)">
                  <div className="min-w-0 flex-1 leading-tight">
                    <div className="truncate text-[12.5px] font-medium">
                      #{order.number} · {order.first_name} {order.last_name}
                    </div>
                    <div className="truncate text-[12px] text-(--tx3)">
                      {order.district} · {timeInDhaka(order.created_at)}
                    </div>
                  </div>
                  <div className="text-right leading-tight">
                    <div className="font-mono text-[12.5px] font-semibold tabular-nums">{takaShown(order.total_paisa)}</div>
                    <div
                      className={cn(
                        "text-[12px] text-(--tx3)",
                        order.status === "cancelled" && "text-(--bad)",
                        order.status === "confirmed" && "text-(--good)",
                      )}
                    >
                      {t(OUTCOMES.find(([status]) => status === order.status)?.[1] ?? order.status)}
                    </div>
                  </div>
                </a>
              ))}
            </div>
          </Panel>
        </div>

        <Products products={figures.products} period={t(range.words)} />

        <details className="more">
          <summary>{t("More: order rates, products not selling, the order calendar")}</summary>
          <div className="mt-3 grid gap-4 lg:grid-cols-2">
            <Panel title={t("Website orders")} sub={t("Orders placed in the last {period}, by where they stand now", { period: t(range.words) })}>
              <Rates outcomes={figures.outcomes} />
              <Outcomes outcomes={figures.outcomes} />
            </Panel>
            <NotSelling idle={figures.not_selling} />
            <Panel title={t("Order calendar")} sub={t("Last 26 weeks, cancelled orders left out")}>
              <Calendar daily={figures.daily} />
            </Panel>
          </div>
        </details>
      </div>
    </section>
  )
}

function Delta({ current, previous }: { current: number; previous: number }) {
  // an unchanged figure is neither good nor bad
  const same = current === previous && current !== 0
  const moved = same ? null : change(current, previous)
  return (
    <span className={cn("mt-1 flex items-center gap-1 text-[12px] font-medium text-(--tx3)", moved && (moved.up ? "text-(--good)" : "text-(--bad)"))}>
      {moved ? `${moved.up ? "▲" : "▼"} ${moveText(moved.text)}` : same ? t("Same") : "—"}
      <span className="font-normal text-(--tx3)">{same ? t("as before") : t("vs before")}</span>
    </span>
  )
}

/** The next of 1, 2, 5, 10, 20, 50… at or above `n`. */
function round125(n: number) {
  let unit = 1
  while (unit * 10 <= n) unit *= 10
  return [1, 2, 5, 10].map((k) => k * unit).find((step) => step >= n) ?? unit * 10
}

function MainChart({ measure, current, website, previous, dates }: { measure: Measure; current: number[]; website: number[] | null; previous: number[] | null; dates: { from: string; to: string }[] }) {
  const wrap = React.useRef<HTMLDivElement>(null)
  const [width, setWidth] = React.useState(0)
  const [over, setOver] = React.useState(-1)
  React.useEffect(() => {
    const element = wrap.current
    if (!element) return
    const watch = new ResizeObserver(() => setWidth(element.getBoundingClientRect().width))
    watch.observe(element)
    return () => watch.disconnect()
  }, [])

  const money = measure !== "orders" && measure !== "pieces"
  const H = 260
  const left = 52
  const right = 16
  const top = 18
  const bottom = 28
  const inner = Math.max(10, width - left - right)
  const high = H - top - bottom
  // four equal steps of whole taka (or whole orders and pieces)
  const step = round125(Math.max(money ? 100 : 1, Math.ceil(Math.max(0, ...current, ...(previous ?? [])) / 4)))
  const most = step * 4
  const n = current.length
  const X = (i: number) => left + (n === 1 ? inner / 2 : (i / (n - 1)) * inner)
  const Y = (v: number) => top + high - (v / most) * high
  const line = (values: number[]) =>
    values.map((v, i) => (i ? `C${(X(i - 1) + X(i)) / 2},${Y(values[i - 1]!)} ${(X(i - 1) + X(i)) / 2},${Y(v)} ${X(i)},${Y(v)}` : `M${X(0)},${Y(v)}`)).join(" ")
  const axis = (v: number) => {
    const whole = money ? v / 100 : v
    return digits(`${money ? "৳" : ""}${whole >= 1000 ? `${whole / 1000}k` : whole}`)
  }
  const marks = Math.min(width < 520 ? 3 : 6, n)
  const span = (d: { from: string; to: string }) => (d.from === d.to ? dayLabel(d.to, true) : `${dayLabel(d.from)} – ${dayLabel(d.to)}`)
  const point = over >= 0 && over < n ? over : -1
  const drawn = line(current)
  const under = website ? line(website) : null

  return (
    <div ref={wrap} className="relative px-1 pb-2" style={{ minHeight: H }}>
      {width > 0 && (
        <svg
          width={width - 8}
          height={H}
          role="img"
          aria-label={t(money ? "Sales over time" : measure === "orders" ? "Orders over time" : "Pieces sold over time")}
          className="touch-pan-y select-none"
          onPointerLeave={() => setOver(-1)}
          onPointerMove={(e) => {
            const x = e.clientX - e.currentTarget.getBoundingClientRect().left
            setOver(Math.max(0, Math.min(n - 1, Math.round(((x - left) / inner) * (n - 1)))))
          }}
        >
          {[0, 1, 2, 3, 4].map((i) => (
            <g key={i}>
              <line x1={left} x2={width - right} y1={Y(step * i)} y2={Y(step * i)} className="stroke-(--grid)" strokeDasharray={i ? "2 4" : undefined} />
              <text x={left - 8} y={Y(step * i) + 3.5} textAnchor="end" fontSize="12" className="fill-(--tx3)">
                {axis(step * i)}
              </text>
            </g>
          ))}
          {Array.from({ length: marks }, (_, k) => {
            const i = Math.round((k / Math.max(1, marks - 1)) * (n - 1))
            return (
              <text key={k} x={X(i)} y={H - 8} textAnchor={k === 0 ? "start" : k === marks - 1 ? "end" : "middle"} fontSize="12" className="fill-(--tx3)">
                {i === n - 1 ? t("Today") : dayLabel(dates[i]!.from)}
              </text>
            )
          })}
          {previous && <path d={line(previous)} fill="none" strokeWidth="1.5" strokeDasharray="4 4" className="stroke-(--tx3)" />}
          <path d={`${drawn} L${X(n - 1)},${top + high} L${X(0)},${top + high}Z`} className="sd-in fill-(--acc2)" />
          {under && <path d={`${under} L${X(n - 1)},${top + high} L${X(0)},${top + high}Z`} className="sd-in fill-(--acc)" opacity={0.45} />}
          <path d={drawn} fill="none" strokeWidth="2.2" strokeLinecap="round" pathLength={1} strokeDasharray="1" className="stroke-(--acc)" style={{ animation: "sd-draw .9s cubic-bezier(.3,.7,.2,1) both" }} />
          <circle cx={X(n - 1)} cy={Y(current[n - 1] ?? 0)} r="4" className="fill-(--acc)" />
          {point >= 0 && (
            <g>
              <line x1={X(point)} x2={X(point)} y1={top} y2={top + high} className="stroke-(--bd2)" />
              <circle cx={X(point)} cy={Y(current[point]!)} r="5" strokeWidth="2.5" className="fill-(--card) stroke-(--acc)" />
            </g>
          )}
        </svg>
      )}
      {point >= 0 && (
        <div
          className="pointer-events-none absolute top-3 w-[184px] rounded-[10px] border border-(--bd2) bg-(--card) p-2.5 text-[12px] shadow-lg"
          style={{ left: X(point) > width - 210 ? Math.max(4, X(point) - 196) : X(point) + 12 }}
        >
          <div className="text-[12px] text-(--tx3)">{span(dates[point]!)}</div>
          <div className="mt-1 flex justify-between gap-2">
            <span>{t("This period")}</span>
            <span className="font-mono font-semibold tabular-nums">{shown(measure, current[point]!)}</span>
          </div>
          {website && (
            <>
              <div className="flex justify-between gap-2 text-(--tx2)">
                <span>{t("Website")}</span>
                <span className="font-mono tabular-nums">{shown(measure, website[point]!)}</span>
              </div>
              <div className="flex justify-between gap-2 text-(--tx2)">
                <span>{t("Counter")}</span>
                <span className="font-mono tabular-nums">{shown(measure, current[point]! - website[point]!)}</span>
              </div>
            </>
          )}
          {previous && (
            <div className="mt-0.5 flex justify-between gap-2 text-(--tx2)">
              <span>{t("Before")}</span>
              <span className="font-mono tabular-nums">{shown(measure, previous[point]!)}</span>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Outcomes({ outcomes }: { outcomes: Figures["outcomes"] }) {
  const placed = OUTCOMES.reduce((total, [status]) => total + outcomes[status], 0)
  const rows = OUTCOMES.filter(([status]) => ALWAYS.includes(status) || outcomes[status] > 0)
  return (
    <div className="flex flex-col gap-3 px-5 pt-1 pb-5">
      <div className="flex items-baseline justify-between text-[12px]">
        <span className="text-(--tx2)">{t("Placed")}</span>
        <span className="font-mono font-semibold tabular-nums">{count(placed)}</span>
      </div>
      {rows.map(([status, label], i) => {
        const share = placed ? outcomes[status] / placed : 0
        return (
          <div key={status}>
            <div className="mb-1.5 flex items-baseline justify-between text-[12px]">
              <span className="text-(--tx2)">{t(label)}</span>
              <span className="font-mono font-semibold tabular-nums">
                {count(outcomes[status])}
                <span className="ml-2 text-[12px] font-medium text-(--tx3)">{digits(`${Math.round(share * 100)}%`)}</span>
              </span>
            </div>
            <div className="h-[14px] overflow-hidden rounded-[6px] bg-(--hv)">
              <div
                className={cn("sd-grow h-full rounded-[6px] bg-(--acc)", status === "cancelled" && "bg-(--bad)", status === "returned" && "bg-(--bad)")}
                style={{ width: `${share * 100}%`, animationDelay: `${i * 70}ms` }}
              />
            </div>
          </div>
        )
      })}
    </div>
  )
}

function Calendar({ daily }: { daily: Day[] }) {
  const [over, setOver] = React.useState<Day | null>(null)
  const weeks = calendar(daily, 26)
  const facts = habits(daily.slice(-182))
  const most = Math.max(1, ...weeks.flat().map((day) => day?.orders ?? 0))
  const shade = (k: number) => `color-mix(in srgb, var(--acc) ${Math.round(18 + k * 82)}%, transparent)`
  return (
    <div className="px-5 pt-1 pb-5">
      <div className="flex gap-[2px] sm:gap-[3px]">
        {weeks.map((week, w) => (
          <div key={w} className="flex flex-1 flex-col gap-[2px] sm:gap-[3px]">
            {week.map((day, d) => (
              <div
                key={d}
                className="aspect-square w-full rounded-[3px]"
                title={day ? t.count(day.orders, "{day}: {n} order", "{day}: {n} orders", { day: dayLabel(day.date, true) }) : undefined}
                onPointerEnter={() => setOver(day)}
                onPointerLeave={() => setOver(null)}
                style={{ background: !day ? "transparent" : day.orders === 0 ? "var(--hv)" : shade((day.orders / most) ** 0.6) }}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-3 text-[12px] text-(--tx3)">
        {over
          ? t.node(over.orders === 1 ? "{n} order · {day}" : "{n} orders · {day}", { n: <span className="font-mono font-semibold text-(--tx)">{count(over.orders)}</span>, day: dayLabel(over.date, true) })
          : t.node(facts.total === 1 ? "{n} order in 26 weeks" : "{n} orders in 26 weeks", { n: <span className="font-mono font-semibold text-(--tx)">{count(facts.total)}</span> })}
      </div>
    </div>
  )
}

function Products({ products, period }: { products: Figures["products"]; period: string }) {
  // the server sends them most pieces first
  const rows = products
  const heading = (text: string) => <th className="px-2 py-2 text-right font-medium">{text}</th>
  return (
    <Panel title={t("Best sellers")} sub={t("Last {period}, up to 20 products by pieces. Sales are the items without delivery.", { period })}>
      {rows.length === 0 ? (
        <div className="px-3 pb-3">
          <Empty>{t("Nothing sold in these days.")}</Empty>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="text-left text-[12px] tracking-[0.06em] text-(--tx3) uppercase">
                <th className="py-2 pr-2 pl-5 font-medium">{t("Product")}</th>
                {heading(t("Pieces"))}
                {heading(t("Sales"))}
                <th className="py-2 pr-5 pl-2 text-right font-medium">{t("Pieces vs before")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((product) => {
                const moved = product.pieces === product.previous_pieces ? null : change(product.pieces, product.previous_pieces)
                return (
                  <tr key={product.product_id} className="border-t border-(--bd)">
                    <td className="py-2.5 pr-2 pl-5">
                      <a href={`#/products/${product.product_id}`} className="flex items-center gap-2.5">
                        {product.thumbnail ? (
                          <img src={product.thumbnail} alt="" className="h-8 w-8 shrink-0 rounded-[8px] object-cover" />
                        ) : (
                          <span className="h-8 w-8 shrink-0 rounded-[8px] bg-(--hv)" />
                        )}
                        <span className="font-medium">{product.title}</span>
                      </a>
                    </td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums">{count(product.pieces)}</td>
                    <td className="px-2 py-2.5 text-right font-mono tabular-nums">{takaShown(product.sales_paisa)}</td>
                    <td className={cn("py-2.5 pr-5 pl-2 text-right font-mono whitespace-nowrap tabular-nums", moved && (moved.up ? "text-(--good)" : "text-(--bad)"))}>
                      {moved ? `${moved.up ? "▲" : "▼"} ${moveText(moved.text)}` : "—"}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

const RATES = [
  ["confirmed", "Confirmed", "of the calls answered"],
  ["delivered", "Delivered", "of the parcels that finished their trip"],
  ["cancelled", "Cancelled or brought back", "of all orders placed"],
] as const

/** The three rates, red past the old shop's limits (fewer than 80% delivered, more than 20% lost). */
function Rates({ outcomes }: { outcomes: Figures["outcomes"] }) {
  const got = rates(outcomes)
  return (
    <div className="grid grid-cols-3 gap-2 px-5 pt-1 pb-3">
      {RATES.map(([key, label, of]) => {
        const rate: Rate = got[key]
        return (
          <div key={key} className={cn("min-w-0 rounded-[12px] border border-(--bd) p-2.5", rate.alert && "border-(--bad) bg-[color-mix(in_srgb,var(--bad)_8%,transparent)]")}>
            <span className="block text-[12px] font-medium text-(--tx2)">{t(label)}</span>
            <span className={cn("block text-[20px] font-semibold tabular-nums", rate.alert && "text-(--bad)")}>{rate.percent === null ? "—" : digits(`${rate.percent}%`)}</span>
            <span className="block text-[12px] text-(--tx3)">{t("{part} of {whole}", { part: count(rate.part), whole: count(rate.whole) })} {t(of)}</span>
          </div>
        )
      })}
    </div>
  )
}

const IDLE_FIRST = 5

/** Products with stock on the shelf that sold nothing in 30 days: the first five, the rest on a tap. */
function NotSelling({ idle }: { idle: Figures["not_selling"] }) {
  const [all, setAll] = React.useState(false)
  const rows = all ? idle.items : idle.items.slice(0, IDLE_FIRST)
  return (
    <Panel title={t("Not selling")} sub={t("Stock on the shelf that sold nothing in the last 30 days, most money tied up first")}>
      <div className="flex flex-col px-3 pb-3">
        {idle.count === 0 && <Empty>{t("Every product with stock sold in the last 30 days.")}</Empty>}
        {rows.map((product) => (
          <a key={product.product_id} href={`#/products/${product.product_id}`} className="flex min-h-[44px] items-center gap-3 rounded-[10px] px-2 py-1.5 hover:bg-(--hv)">
            {product.thumbnail ? <img src={product.thumbnail} alt="" className="h-8 w-8 shrink-0 rounded-[8px] object-cover" /> : <span className="h-8 w-8 shrink-0 rounded-[8px] bg-(--hv)" />}
            <span className="min-w-0 flex-1 truncate text-[13px] font-medium">{product.title}</span>
            <span className="text-right text-[12px] leading-tight text-(--tx3)">
              <span className="block">{t.count(product.pieces, "{n} piece", "{n} pieces")}</span>
              <span className="block font-mono font-semibold text-(--tx) tabular-nums">{product.value_paisa == null ? t("no cost price") : takaShown(product.value_paisa)}</span>
            </span>
          </a>
        ))}
        {idle.count > IDLE_FIRST && (
          <button type="button" className="quiet mt-2 self-start" onClick={() => setAll((on) => !on)}>
            {all ? t("Show fewer") : t("Show all {n}", { n: idle.count })}
          </button>
        )}
        {all && idle.count > idle.items.length && <span className="mt-1 text-[12px] text-(--tx3)">{t("The first {n} are shown.", { n: idle.items.length })}</span>}
      </div>
    </Panel>
  )
}
