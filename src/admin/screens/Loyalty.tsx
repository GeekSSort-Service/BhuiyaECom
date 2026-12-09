// Loyalty points (spec/08 §2.14): a delivered order earns points for its mobile number. The owner sees who holds
// points, changes the rules, gives or takes points by hand, and turns a customer's points into a one-use voucher code
// that the customer types at checkout. The server counts every point; this screen only shows what it says.

import { Coins, Gift, History, Users, Wallet } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { get, post, type Schemas } from "../api"
import { Badge, Drawer, Loading, Nothing, PageHead, StatTabs, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { cn } from "../lib/utils"
import { takaShown } from "../logic/money"
import { FieldError, Problem, useAction, useLoad } from "../ui"
import { digits, locale, num, words as wordsOf } from "../lang"

const t = wordsOf("loyalty")

type Settings = Schemas["LoyaltySettings"]
type Entry = Schemas["LoyaltyEntry"]

const day = (at: string) => new Date(at).toLocaleDateString(locale(), { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" })
const moment = (at: string) => new Date(at).toLocaleString(locale(), { timeZone: "Asia/Dhaka", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
const signed = (points: number) => digits(points > 0 ? `+${points}` : String(points))

const KIND: Record<string, [string, "good" | "warn" | "plain"]> = {
  earn: ["Earned", "good"],
  redeem: ["Redeemed", "plain"],
  adjust: ["Adjusted", "warn"],
}

/** What a movement was about, in words. */
function about(entry: Entry): string {
  // the order number and the code stay in Western digits: they are typed back
  if (entry.kind === "earn") return t("Order #{number} · {amount} spent", { number: String(entry.order_number ?? "?"), amount: takaShown(entry.spend_paisa ?? 0) })
  if (entry.kind === "redeem") {
    const vars = { code: entry.code ?? "", amount: takaShown(entry.value_paisa ?? 0) }
    return entry.code_used ? t("Voucher {code} · {amount} · used", vars) : t("Voucher {code} · {amount} · not used yet", vars)
  }
  return [entry.note, entry.staff && t("by {name}", { name: entry.staff })].filter(Boolean).join(" · ") || t("Changed by hand")
}

export function Loyalty() {
  const { data, error, again } = useLoad(() => get<Schemas["Loyalty"]>("/admin/loyalty"), [])
  const [opened, setOpened] = useState<string | null>(null)
  const [typed, setTyped] = useState("")
  const [words, setWords] = useState("")
  const shownCustomers = (data?.customers ?? []).filter((c) => !words || c.phone.includes(words) || (c.name ?? "").toLowerCase().includes(words.toLowerCase())).slice(0, 200)

  return (
    <>
      <PageHead title={t("Loyalty")} icon={Gift} sub={t("Points for delivered orders, kept against each mobile number and spent as a voucher code at checkout.")} />
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && (
        <>
          <StatTabs
            label={t("Loyalty figures")}
            value={null}
            items={[
              { key: "customers", fixed: true, label: t("Customers"), count: data.summary.customers, hint: t("hold points"), icon: Users, tone: "plain" },
              { key: "points", fixed: true, label: t("Points held"), count: data.summary.points, hint: t("not yet redeemed"), icon: Coins, tone: "good" },
              { key: "worth", fixed: true, label: t("Worth"), count: takaShown(data.summary.value_paisa), hint: t("as vouchers under today's rules"), icon: Wallet, tone: "warn" },
            ]}
          />
          <Rules now={data.settings} onSaved={again} />
          <section className="card">
            <h2 className="m-0!">{t("Balances")}</h2>
            <div className="mt-3 flex flex-wrap items-end gap-3">
              <input className="min-w-[220px] flex-1" type="search" aria-label={t("Find a phone or name")} placeholder={t("Find a phone or name")} value={words} onChange={(e) => setWords(e.target.value.trim())} />
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (typed.trim()) setOpened(typed.trim())
                }}
              >
                <input className="w-[170px]" inputMode="tel" aria-label={t("Open a mobile number")} placeholder="01XXXXXXXXX" value={typed} onChange={(e) => setTyped(e.target.value)} />
                <button type="submit" className="quiet">
                  {t("Open number")}
                </button>
              </form>
            </div>
          </section>
          {data.customers.length === 0 ? (
            <Nothing icon={Gift} title={t("No balances yet")}>
              {t("Points appear here when the first delivered order earns them.")}
            </Nothing>
          ) : (
            <div className="card table-card">
              <div className="thead loyalty-grid" aria-hidden>
                <span>{t("Customer")}</span>
                <span>{t("Mobile")}</span>
                <span className="num">{t("Points")}</span>
                <span className="num">{t("Worth")}</span>
                <span>{t("Last change")}</span>
                <span />
              </div>
              {shownCustomers.map((c) => (
                <div key={c.phone} className="trow loyalty-grid" data-phone={c.phone}>
                  <span className="min-w-0">
                    <strong className="block truncate">{c.name ?? t("Customer")}</strong>
                    <span className="only-narrow block text-[13px] text-(--tx3)">
                      {c.phone} · {c.value_paisa == null ? t("under the minimum") : takaShown(c.value_paisa)}
                    </span>
                  </span>
                  <span className="only-wide tabular-nums">{c.phone}</span>
                  <span className="num">{c.value_paisa == null ? <strong>{num(c.points)}</strong> : <Badge tone="good">{num(c.points)}</Badge>}</span>
                  <span className="only-wide num">{c.value_paisa == null ? <span className="text-(--tx3)">{t("under the minimum")}</span> : takaShown(c.value_paisa)}</span>
                  <span className="only-wide text-(--tx2)">{c.last_at ? day(c.last_at) : ""}</span>
                  <span className="flex justify-end">
                    <button type="button" className="quiet" onClick={() => setOpened(c.phone)}>
                      {t("Open")}
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}
          <Moves entries={data.recent} onOpen={setOpened} />
        </>
      )}
      {opened && data && (
        <Customer
          phone={opened}
          rules={data.settings}
          onClose={() => setOpened(null)}
          onChanged={() => {
            again()
          }}
        />
      )}
    </>
  )
}

function Rules({ now, onSaved }: { now: Settings; onSaved: () => void }) {
  const [on, setOn] = useState(now.on)
  const [earn, setEarn] = useState(String(now.earn_per_taka))
  const [worth, setWorth] = useState(String(now.point_taka))
  const [least, setLeast] = useState(String(now.min_redeem))
  const [since, setSince] = useState(now.since ?? "")
  const action = useAction(["earn_per_taka", "point_taka", "min_redeem", "since"])
  const whole = (text: string) => (/^\d{1,7}$/.test(text.trim()) ? Number(text.trim()) : null)
  const e = whole(earn)
  const w = whole(worth)
  const l = whole(least)
  const problem =
    e === null || e < 1 || e > 100000
      ? t("Spend per point is a whole number of taka, 1 or more")
      : w === null || w < 1 || w > 1000
        ? t("A point is worth a whole number of taka, 1 to 1000")
        : l === null || l > 1000000
          ? t("The minimum is a whole number of points")
          : ""

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (problem || e === null || w === null || l === null) return
    action.run(async () => {
      await post<Schemas["LoyaltySaved"]>("/admin/loyalty", { on, earn_per_taka: e, point_taka: w, min_redeem: l, since: since || null } satisfies Settings)
      toast(t("Loyalty settings saved"))
      onSaved()
    })
  }

  return (
    <form className="card" onSubmit={save}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="m-0! mr-auto">{t("Rules")}</h2>
        <label className="ui-reset flex cursor-pointer items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={on}
            aria-label={t("Give points for delivered orders")}
            onClick={() => setOn(!on)}
            className={cn("relative block h-[24px] w-[42px] rounded-full bg-(--bd2) transition-colors", on && "bg-(--good)")}
          >
            <span className={cn("absolute top-[3px] left-[3px] h-[18px] w-[18px] rounded-full bg-white shadow transition-all", on && "left-[21px]")} />
          </button>
          <span className="font-medium">{t("Give points for delivered orders")}</span>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="field mb-0! w-[150px]">
          <span>{t("Spend per point (৳)")}</span>
          <input inputMode="numeric" value={earn} onChange={(ev) => setEarn(ev.target.value)} {...action.box("earn_per_taka")} />
          <FieldError of={action} name="earn_per_taka" />
        </label>
        <label className="field mb-0! w-[150px]">
          <span>{t("Point worth (৳)")}</span>
          <input inputMode="numeric" value={worth} onChange={(ev) => setWorth(ev.target.value)} {...action.box("point_taka")} />
          <FieldError of={action} name="point_taka" />
        </label>
        <label className="field mb-0! w-[170px]">
          <span>{t("Minimum to redeem (points)")}</span>
          <input inputMode="numeric" value={least} onChange={(ev) => setLeast(ev.target.value)} {...action.box("min_redeem")} />
          <FieldError of={action} name="min_redeem" />
        </label>
        <label className="field mb-0!">
          <span>{t("Orders from (empty: from today)")}</span>
          <input type="date" value={since} onChange={(ev) => setSince(ev.target.value)} {...action.box("since")} />
          <FieldError of={action} name="since" />
        </label>
        <button type="submit" disabled={!!problem || action.busy}>
          {t("Save rules")}
        </button>
      </div>
      <p className="soft mb-0! mt-2!">
        {problem ? (
          <span className="text-(--bad)">{problem}</span>
        ) : (
          t("৳{spend} spent on products (after any discount, delivery not counted) earns 1 point when the order is delivered. {least} points make a ৳{worth} voucher.", { spend: e ?? 0, least: l ?? 0, worth: (l ?? 0) * (w ?? 0) })
        )}
      </p>
      <Problem text={action.error} />
    </form>
  )
}

function Moves({ entries, onOpen }: { entries: Entry[]; onOpen: (phone: string) => void }) {
  if (entries.length === 0) return null
  return (
    <>
      <h2 className="mt-5! mb-2!">{t("Latest movements")}</h2>
      <div className="card table-card">
        <div className="thead moves-grid" aria-hidden>
          <span className="num">{t("Points")}</span>
          <span>{t("Kind")}</span>
          <span>{t("Customer")}</span>
          <span>{t("About")}</span>
          <span>{t("When")}</span>
        </div>
        {entries.map((entry) => (
          <Move key={entry.id} entry={entry} onOpen={onOpen} />
        ))}
      </div>
    </>
  )
}

function Move({ entry, onOpen }: { entry: Entry; onOpen?: (phone: string) => void }) {
  const [kind, tone] = KIND[entry.kind] ?? ["Changed", "plain"]
  const label = t(kind)
  return (
    <div className="trow moves-grid">
      <strong className={cn("num", entry.points > 0 ? "text-(--good)" : "text-(--bad)")}>{signed(entry.points)}</strong>
      <span className="only-wide">
        <Badge tone={tone}>{label}</Badge>
      </span>
      <span className="min-w-0">
        {onOpen ? (
          <button type="button" className="ui-reset block truncate text-left font-medium" onClick={() => onOpen(entry.phone)}>
            {entry.name ?? entry.phone}
          </button>
        ) : (
          <span className="block truncate font-medium">{label}</span>
        )}
        <span className="block truncate text-[13px] text-(--tx3)">
          {onOpen && entry.name ? entry.phone : ""}
          <span className="only-narrow">
            {onOpen ? ` ${label} · ` : ""}
            {about(entry)} · {moment(entry.created_at)}
          </span>
        </span>
      </span>
      <span className="only-wide truncate text-(--tx2)">{about(entry)}</span>
      <span className="only-wide text-(--tx2)">{moment(entry.created_at)}</span>
    </div>
  )
}

function Customer({ phone, rules, onClose, onChanged }: { phone: string; rules: Settings; onClose: () => void; onChanged: () => void }) {
  const [round, setRound] = useState(0)
  const { data, error } = useLoad(() => get<Schemas["LoyaltyCustomer"]>(`/admin/loyalty/customers/${encodeURIComponent(phone)}`), [phone, round])
  const [points, setPoints] = useState("")
  const [note, setNote] = useState("")
  // one key per press: a repeat after a lost connection is not counted twice
  const [adjustKey, setAdjustKey] = useState(newKey)
  const [voucherKey, setVoucherKey] = useState(newKey)
  const [voucher, setVoucher] = useState<Schemas["LoyaltyRedeemed"] | null>(null)
  const adjusting = useAction(["points", "note"])
  const redeeming = useAction()
  const n = /^[+-]?\d{1,7}$/.test(points.trim()) ? Number(points.trim()) : null
  useEffect(() => setVoucher(null), [phone])
  const changed = () => {
    setRound((r) => r + 1)
    onChanged()
  }

  const adjust = (event: FormEvent) => {
    event.preventDefault()
    if (!n) return
    adjusting.run(async () => {
      const done = await post<Schemas["LoyaltyAdjusted"]>("/admin/loyalty/adjust", { phone, points: n, note: note.trim(), key: adjustKey } satisfies Schemas["LoyaltyAdjust"])
      toast(t("Points adjusted: {phone} now has {balance}.", { phone: done.phone, balance: done.balance }))
      setAdjustKey(newKey())
      setPoints("")
      setNote("")
      changed()
    })
  }
  const redeem = () =>
    redeeming.run(async () => {
      const done = await post<Schemas["LoyaltyRedeemed"]>("/admin/loyalty/redeem", { phone, key: voucherKey } satisfies Schemas["LoyaltyRedeem"])
      setVoucher(done)
      setVoucherKey(newKey())
      toast(t.count(done.points, "{n} point used: voucher {code}, {amount} off.", "{n} points used: voucher {code}, {amount} off.", { code: done.code, amount: takaShown(done.value_paisa) }))
      changed()
    })

  return (
    <Drawer title={data?.name ?? phone} sub={data ? `${data.phone} · ${t.count(data.points, "{n} point", "{n} points")}` : undefined} wide onClose={onClose}>
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && (
        <>
          <section className="card">
            <div className="flex flex-wrap items-center gap-3">
              <span className="mr-auto">
                <strong className="block text-[22px] tabular-nums">{t.count(data.points, "{n} point", "{n} points")}</strong>
                <span className="text-(--tx2)">
                  {data.value_paisa == null ? t("A voucher starts at {n} points.", { n: rules.min_redeem }) : t("Worth a {amount} voucher now.", { amount: takaShown(data.value_paisa) })}
                  {!rules.on && ` ${t("The programme is off: nothing can be redeemed.")}`}
                </span>
              </span>
              <button type="button" disabled={data.value_paisa == null || !rules.on || redeeming.busy} onClick={redeem}>
                {t("Make voucher")}
              </button>
            </div>
            {voucher && (
              <p className="mb-0! mt-3! rounded-[10px] bg-(--hv) p-3">
                {t.node("Give the customer this code: {code}. It takes {amount} off the products of one order.", {
                  code: <strong className="font-mono text-[18px] tracking-wide">{voucher.code}</strong>,
                  amount: takaShown(voucher.value_paisa),
                })}
              </p>
            )}
            <Problem text={redeeming.error} />
          </section>
          <form className="card" onSubmit={adjust}>
            <h3 className="m-0! mb-2!">{t("Adjust points")}</h3>
            <div className="flex flex-wrap items-end gap-3">
              <label className="field mb-0! w-[150px]">
                <span>{t("Points (+ give, − take)")}</span>
                <input inputMode="numeric" value={points} placeholder="+50" onChange={(e) => setPoints(e.target.value)} {...adjusting.box("points")} />
                <FieldError of={adjusting} name="points" />
              </label>
              <label className="field mb-0! min-w-[200px] flex-1">
                <span>{t("Why")}</span>
                <input value={note} maxLength={300} placeholder={t("Gift for a late parcel")} onChange={(e) => setNote(e.target.value)} {...adjusting.box("note")} />
                <FieldError of={adjusting} name="note" />
              </label>
              <button type="submit" disabled={!n || adjusting.busy}>
                {t("Adjust")}
              </button>
            </div>
            <Problem text={adjusting.error} />
          </form>
          <h3 className="mb-2! flex items-center gap-2">
            <History size={16} aria-hidden /> {t("History")}
          </h3>
          {data.entries.length === 0 ? (
            <p className="soft">{t("No points yet for this number.")}</p>
          ) : (
            <div className="card table-card">
              {data.entries.map((entry) => (
                <Move key={entry.id} entry={entry} />
              ))}
            </div>
          )}
        </>
      )}
    </Drawer>
  )
}
