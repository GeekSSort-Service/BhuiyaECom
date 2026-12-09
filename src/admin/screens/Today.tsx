// The top of the dashboard: today's figures, then what needs a person now (only what has something in it, each linking
// to its page and tab), then the stock's worth. Each figure is shown once. The stock counts are Inventory's own, and
// the others come from the same queries as their pages, so the two never disagree.

import { ArrowRight, Lightbulb } from "lucide-react"
import { useState, type ReactNode } from "react"
import { get, post, type Schemas } from "../api"
import { Drawer, Loading, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { takaShown } from "../logic/money"
import { Problem, useAction, useLoad } from "../ui"
import { num, when, words } from "../lang"

const t = words("dashboard")

function Figure({ label, value, children, href, tone }: { label: string; value: string; children?: ReactNode; href?: string; tone?: "good" | "bad" | "feature" }) {
  const body = (
    <>
      <span className={cn("block text-[12.5px] font-medium text-(--tx2)", tone === "feature" && "text-white/80!")}>{label}</span>
      <span className={cn("block truncate text-[24px] leading-tight font-semibold tracking-[-0.02em] tabular-nums sm:text-[28px]", tone === "good" && "text-(--good)", tone === "bad" && "text-(--bad)")}>{value}</span>
      <span className={cn("block text-[12px] text-(--tx3)", tone === "feature" && "text-white/75!")}>{children}</span>
    </>
  )
  const look = cn("enter min-w-0 rounded-[16px] border border-(--bd) bg-(--card) p-4 shadow-(--shadow)", tone === "feature" && "border-transparent bg-(--acc-btn) text-white")
  return href ? (
    <a href={href} className={cn(look, "text-(--tx) no-underline transition-transform hover:-translate-y-px")}>
      {body}
    </a>
  ) : (
    <div className={look}>{body}</div>
  )
}

type Need = { label: string; value: string; href?: string; open?: () => void; tone: "bad" | "warn"; names?: string }

/** What needs a person now, each with its count and a link to the right page and tab. Only those with something in. */
function needsOf(figures: Schemas["Dashboard"], counts: Schemas["StockList"]["counts"] | undefined, low: string | undefined, openCouriers: () => void): Need[] {
  const n = figures.needs
  const all: (Need & { count: number })[] = [
    { label: t("Orders to confirm"), count: n.to_confirm, value: num(n.to_confirm), href: "#/orders", tone: "warn" },
    { label: t("Orders to ship"), count: n.to_ship, value: num(n.to_ship), href: "#/orders?status=confirmed", tone: "warn" },
    {
      label: t.count(n.with_couriers_orders, "Cash of {n} delivered order still with couriers", "Cash of {n} delivered orders still with couriers"),
      count: n.with_couriers_paisa,
      value: takaShown(n.with_couriers_paisa),
      open: openCouriers,
      tone: "warn",
    },
    { label: t("Messages overdue"), count: n.support_overdue, value: num(n.support_overdue), href: "#/support?tab=overdue", tone: "bad" },
    { label: t("Reviews waiting"), count: n.reviews_waiting, value: num(n.reviews_waiting), href: "#/reviews", tone: "warn" },
    { label: t("Customers to remind"), count: n.to_remind, value: num(n.to_remind), href: "#/reminders", tone: "warn" },
    { label: t("Out of stock"), count: counts?.out ?? 0, value: num(counts?.out ?? 0), href: "#/stock?status=out", tone: "bad" },
    { label: t("Running low"), count: counts?.low ?? 0, value: num(counts?.low ?? 0), href: "#/stock?status=low", tone: "warn", names: low },
    { label: t("Expired"), count: counts?.expired ?? 0, value: num(counts?.expired ?? 0), href: "#/stock?expiry=expired", tone: "bad" },
    { label: t("Expiring in 90 days"), count: counts?.expiring ?? 0, value: num(counts?.expiring ?? 0), href: "#/stock?expiry=soon", tone: "warn" },
    {
      label: t.count(n.suppliers_owed, "You owe {n} supplier", "You owe {n} suppliers"),
      count: n.supplier_dues_paisa,
      value: takaShown(n.supplier_dues_paisa),
      href: "#/purchases",
      tone: "warn",
    },
    {
      label: t.count(n.customers_owing, "{n} customer owes the counter", "{n} customers owe the counter"),
      count: n.counter_dues_paisa,
      value: takaShown(n.counter_dues_paisa),
      href: "#/counter?dues",
      tone: "warn",
    },
  ]
  return all.filter((need) => need.count > 0)
}

/** The first few products running low: "Sample soap (2 left), Lamp · Red (1 left)". */
function lowNames(rows: Schemas["StockRow"][], all: number) {
  const names = rows.map((row) => t("{name} ({n} left)", { name: row.variant_title ? `${row.title} · ${row.variant_title}` : row.title, n: row.available ?? 0 }))
  return all > rows.length ? t("{names} and {n} more", { names: names.join(", "), n: all - rows.length }) : names.join(", ")
}

export function Today({ figures, onChange }: { figures: Schemas["Dashboard"]; onChange: () => void }) {
  const stock = useLoad(() => get<Schemas["StockList"]>("/admin/stock?status=low&limit=5"), [figures])
  const uncosted = useLoad(() => get<Schemas["StockList"]>("/admin/stock?limit=1&missing=cost"), [figures])
  const [couriers, setCouriers] = useState(false)
  const today = figures.daily.at(-1)!
  const more = today.sales_paisa - figures.daily.at(-2)!.sales_paisa
  const against = more === 0 ? t("same as yesterday") : t(more > 0 ? "{amount} more than yesterday" : "{amount} less than yesterday", { amount: takaShown(Math.abs(more)) })
  const now = figures.profit.today
  const counts = stock.data?.counts
  const low = stock.data && stock.data.items.length > 0 ? lowNames(stock.data.items, stock.data.count) : undefined
  const needs = needsOf(figures, counts, low, () => setCouriers(true))
  const drawer = figures.drawer

  return (
    <div>
      <h2 className="mt-0!">{t("Today")}</h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Figure label={t("Sales today")} value={takaShown(today.sales_paisa)}>
          <span className="block font-medium text-(--tx2)">{t("Website {website} · Counter {counter}", { website: takaShown(today.website_paisa), counter: takaShown(today.counter_paisa) })}</span>
          {t.count(today.orders, "{n} sale, delivery included · {against}", "{n} sales, delivery included · {against}", { against })}
          {figures.refunds_today_paisa > 0 && ` · ${t("{amount} handed back at the till", { amount: takaShown(figures.refunds_today_paisa) })}`}
        </Figure>
        <Figure label={t("Profit today")} value={takaShown(now.profit_paisa)} tone="feature">
          {t("{sales} items − {cost} cost", { sales: takaShown(now.sales_paisa), cost: takaShown(now.cost_paisa) })}
          {now.unknown_pieces > 0 && ` · ${t.count(now.unknown_pieces, "{n} piece without a cost price left out", "{n} pieces without a cost price left out")}`}
        </Figure>
        <Figure label={t("Cash in the till drawer")} value={takaShown(drawer.paisa)} href="#/counter">
          {drawer.since ? t("Counted since the last closing, {at}", { at: when(drawer.since, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) }) : t("The day has never been closed at the till")}
        </Figure>
      </div>

      <h2 className="mt-5!">{t("Needs you now")}</h2>
      {needs.length === 0 ? (
        <p className="soft m-0!">{stock.data ? t("Nothing is waiting for you.") : t("Checking…")}</p>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
          {needs.map((need) => {
            const look = "ui-reset flex min-h-[56px] w-full items-center justify-between gap-3 rounded-[14px] border border-(--bd) bg-(--card) px-4 py-3 text-left text-(--tx) no-underline shadow-(--shadow) hover:bg-(--card2)"
            const body = (
              <>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium">{need.label}</span>
                  {need.names && <span className="line-clamp-2 block text-[12px] text-(--tx3)">{need.names}</span>}
                </span>
                <span className={cn("shrink-0 text-[22px] font-semibold tabular-nums", need.tone === "bad" ? "text-(--bad)" : "text-(--warn)")}>{need.value}</span>
              </>
            )
            return need.open ? (
              <button key={need.label} type="button" className={look} onClick={need.open}>
                {body}
              </button>
            ) : (
              <a key={need.label} href={need.href} className={look}>
                {body}
              </a>
            )
          })}
        </div>
      )}

      {stock.data && (
        <a href="#/stock" className="mt-3 flex items-center justify-between gap-3 rounded-[14px] border border-(--bd) bg-(--card) px-4 py-3 text-(--tx) no-underline shadow-(--shadow) hover:bg-(--card2) sm:max-w-[360px]">
          <span className="text-[13.5px] font-medium">
            {t("Stock worth at cost")}
            <span className="block text-[12px] text-(--tx3)">{t.count(stock.data.units, "{n} piece now", "{n} pieces now")}</span>
          </span>
          <span className="text-[20px] font-semibold tabular-nums">{takaShown(stock.data.value_paisa)}</span>
        </a>
      )}

      {!!uncosted.data?.count && (
        <a href="#/stock" className="tip mt-3! items-center! no-underline">
          <Lightbulb size={16} className="flex-none text-(--acc)" aria-hidden />
          <span className="mr-auto text-(--tx)">
            {t.node("{some} have no cost price, so their sales are left out of profit.", {
              some: <strong>{t("{n} of {all} products", { n: uncosted.data.count, all: counts?.all ?? "…" })}</strong>,
            })}
          </span>
          <span className="inline-flex flex-none items-center gap-1 font-semibold">
            {t("Add cost prices")} <ArrowRight size={14} aria-hidden />
          </span>
        </a>
      )}

      {couriers && <CourierMoney onClose={() => setCouriers(false)} onChange={onChange} />}
    </div>
  )
}

const COURIERS: Record<string, string> = { steadfast: "Steadfast", pathao: "Pathao", carrybee: "CarryBee" }

/** The delivered orders whose cash a courier still holds. When the courier pays, tick what it paid for. */
function CourierMoney({ onClose, onChange }: { onClose: () => void; onChange: () => void }) {
  const { data, error, again } = useLoad(() => get<Schemas["CourierMoney"]>("/admin/courier-money"), [])
  const [ticked, setTicked] = useState<string[]>([])
  // the same key until it is saved: pressing again after a lost connection does not count the money twice
  const [key, setKey] = useState(newKey)
  const action = useAction(["order_ids"])
  const orders = data?.orders ?? []
  const chosen = orders.filter((order) => ticked.includes(order.id))
  const sum = chosen.reduce((total, order) => total + order.total_paisa, 0)
  const all = orders.length > 0 && chosen.length === orders.length
  const flip = (id: string) => setTicked((now) => (now.includes(id) ? now.filter((one) => one !== id) : [...now, id]))

  const save = () =>
    action.run(async () => {
      try {
        const got = await post<Schemas["CourierMoneyRecorded"]>("/admin/courier-money", { key, order_ids: chosen.map((order) => order.id) } satisfies Schemas["CourierMoneyReceived"])
        toast(t.count(got.orders, "{amount} received for {n} order", "{amount} received for {n} orders", { amount: takaShown(got.paisa) }))
        setKey(newKey())
        setTicked([])
        again()
        onChange()
      } catch (problem) {
        // someone else may have marked some of them: show the list as it is now
        setKey(newKey())
        again()
        throw problem
      }
    })

  return (
    <Drawer title={t("Cash still with couriers")} sub={data ? t.count(orders.length, "{n} delivered order · {amount}", "{n} delivered orders · {amount}", { amount: takaShown(data.paisa) }) : undefined} onClose={onClose}>
      <p className="soft mt-0!">{t("When a courier pays you, tick the orders it paid for and press Money received.")}</p>
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && orders.length === 0 && <p className="soft">{t("The couriers have paid for every delivered order.")}</p>}
      {orders.length > 0 && (
        <div className="ui-reset flex flex-col">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-3 border-b border-(--bd) px-1 text-[13px] font-medium">
            <input type="checkbox" checked={all} onChange={() => setTicked(all ? [] : orders.map((order) => order.id))} />
            {t("Tick all")}
          </label>
          {orders.map((order) => (
            <label key={order.id} className="flex min-h-[52px] cursor-pointer items-center gap-3 border-b border-(--bd) px-1 py-2">
              <input type="checkbox" checked={ticked.includes(order.id)} onChange={() => flip(order.id)} />
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[13.5px] font-medium">
                  #{order.number} · {order.name}
                </span>
                <span className="block truncate text-[12px] text-(--tx3)">
                  {COURIERS[order.courier] ?? order.courier}
                  {order.delivered_at && ` · ${t("delivered {day}", { day: when(order.delivered_at, { day: "numeric", month: "short" }) })}`}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{takaShown(order.total_paisa)}</span>
            </label>
          ))}
        </div>
      )}
      <Problem text={action.error} />
      {orders.length > 0 && (
        <div className="row mt-3">
          <button type="button" disabled={action.busy || chosen.length === 0} onClick={() => void save()}>
            {chosen.length === 0 ? t("Tick the orders paid for") : t.count(chosen.length, "Money received · {n} order · {amount}", "Money received · {n} orders · {amount}", { amount: takaShown(sum) })}
          </button>
        </div>
      )}
    </Drawer>
  )
}
