// Ads (spec/08 §2.24): which adverts bring orders that stay, and what they cost. Second tab: live activity on the
// website today (spec/08 §2.25), as a plain list that refreshes itself.

import { Activity, Coins, Eye, Megaphone, MousePointerClick, Radio, ShoppingBag, TrendingUp, Users } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { get, post, type Schemas } from "../api"
import { addDays, foreignShown, lastDays, LINK_TAGS, perClick, timesText, timesTone } from "../logic/ads"
import { Badge, Loading, Nothing, PageHead, Segmented, StatTabs, toast } from "../components/ui/kit"
import { dhakaDay, dhakaShown } from "../logic/day"
import { paisaToTaka, takaShown, takaToPaisa } from "../logic/money"
import { Problem, useAction, useLoad } from "../ui"
import { digits, known, num, words } from "../lang"

const t = words("ads")

type Report = Schemas["AdsReport"]
type Range = 7 | 30 | 90 | "own"

const cancelTone = (percent: number) => (percent >= 40 ? "bad" : percent >= 20 ? "warn" : "good")
const taka = (paisa: number | null | undefined) => (paisa === null || paisa === undefined ? "—" : takaShown(paisa))
const times = (tenths: number | null | undefined) => digits(timesText(tenths))
/** A count with thousands marked, for reading. */
const many = (n: number) => digits(n.toLocaleString("en-IN"))

/** `A`, `A and B`, `A, B and C`. */
const both = (names: string[]) => (names.length < 2 ? names.join("") : t("{some} and {last}", { some: names.slice(0, -1).join(", "), last: names[names.length - 1] ?? "" }))

/** The server's names for where an order came from, by its code, so they can be shown in Bangla. */
const CHANNELS: Record<string, string> = {
  facebook: "Facebook / Instagram ads",
  facebook_free: "Facebook (free)",
  google_ads: "Google Ads",
  search: "Search (free)",
  other: "Other sites",
  direct: "Direct / unknown",
}
const channelName = (c: { channel: string; label: string }) => {
  const english = CHANNELS[c.channel]
  return english ? t(english) : c.label
}
/** The steps of a visit, as the server names them. */
const STEPS: Record<string, string> = {
  visited: "Visited the shop",
  product_view: "Looked at a product",
  add_to_cart: "Added to cart",
  checkout_start: "Started checkout",
}

export function Ads() {
  const [tab, setTab] = useState<"ads" | "live">("ads")
  return (
    <>
      <PageHead title={t("Ads")} icon={Megaphone} sub={t("Which adverts bring orders that stay, what they cost, and who is on the website today.")}>
        <Segmented
          label={t("Show")}
          value={tab}
          onChange={setTab}
          options={[
            ["ads", t("Adverts")],
            ["live", t("Live activity")],
          ]}
        />
      </PageHead>
      {tab === "ads" ? <Adverts /> : <Live />}
    </>
  )
}

function Adverts() {
  const today = dhakaDay()
  const [range, setRange] = useState<Range>(30)
  const [own, setOwn] = useState(lastDays(30, today))
  const { from, to } = range === "own" ? own : lastDays(range, today)
  const { data, error, again } = useLoad(() => get<Report>(`/admin/ads?from=${from}&to=${to}`), [from, to])

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Segmented
          label={t("Days")}
          value={range}
          onChange={setRange}
          options={[
            [7, t("{n} days", { n: 7 })],
            [30, t("{n} days", { n: 30 })],
            [90, t("{n} days", { n: 90 })],
            ["own", t("Choose days")],
          ]}
        />
        {range === "own" && (
          <span className="flex flex-wrap items-center gap-2">
            <input type="date" aria-label={t("First day")} className="w-auto!" value={own.from} max={own.to} onChange={(e) => e.target.value && setOwn({ ...own, from: e.target.value })} />
            <span className="soft">{t("to")}</span>
            <input type="date" aria-label={t("Last day")} className="w-auto!" value={own.to} min={own.from} max={addDays(today, 0)} onChange={(e) => e.target.value && setOwn({ ...own, to: e.target.value })} />
          </span>
        )}
      </div>
      <Problem text={error} />
      {!data && !error && <Loading rows={3} />}
      {data && <ReportView report={data} onRate={again} />}
    </>
  )
}

function ReportView({ report, onRate }: { report: Report; onRate: () => void }) {
  const ads = report.ads
  const untagged = report.total - report.tagged
  return (
    <>
      <StatTabs
        label={t("Adverts")}
        value={null}
        items={[
          { key: "spend", fixed: true, label: t("Ad spend"), count: takaShown(ads.spend_paisa), hint: ads.spend_from === "meta" ? t("from Meta") : t("from Expenses › Ads"), icon: Coins, tone: "plain" },
          { key: "sales", fixed: true, label: t("Sales from ads"), count: takaShown(ads.sales_paisa), hint: t("{kept} orders stayed, {cancelled} cancelled", { kept: ads.kept, cancelled: ads.cancelled }), icon: ShoppingBag, tone: "plain" },
          { key: "cost", fixed: true, label: t("Cost per order"), count: taka(ads.cost_per_order_paisa), hint: t("spend ÷ orders that stayed"), icon: MousePointerClick, tone: "plain" },
          { key: "return", fixed: true, label: t("Sales for each ৳1"), count: times(ads.return_tenths), hint: t("3× or more is good"), icon: TrendingUp, tone: timesTone(ads.return_tenths) },
        ]}
      />
      {untagged > 0 && (
        <p className="card soft">
          {t("{untagged} of {total} orders have no source, so they show as Direct / unknown. Add the link tags below to your adverts.", { untagged, total: report.total })}
        </p>
      )}
      {report.total === 0 ? (
        <Nothing icon={ShoppingBag} title={t("No website orders in these days")} />
      ) : (
        <div className="grid gap-x-4 xl:grid-cols-2">
          <section className="card table-card">
            <h2 className="m-0! px-4 pt-3 pb-2">{t("Where orders came from")}</h2>
            <div className="thead ads-grid" aria-hidden>
              <span>{t("Channel")}</span>
              <span className="num">{t("Orders")}</span>
              <span className="num">{t("Sales")}</span>
              <span className="num">{t("Cancelled")}</span>
              <span className="num">{t("Average")}</span>
            </div>
            {report.channels.map((c) => (
              <div key={c.channel} className="trow ads-grid">
                <span className="min-w-0">
                  <strong className="block truncate">
                    {channelName(c)} {c.paid && <Badge tone="plain">{t("paid")}</Badge>}
                  </strong>
                  <span className="only-narrow block text-[13px] text-(--tx3)">
                    {t("{orders} orders · {cancelled} cancelled ({percent}%)", { orders: c.orders, cancelled: c.cancelled, percent: c.cancel_percent })}
                  </span>
                </span>
                <span className="num only-wide">{num(c.orders)}</span>
                <strong className="num">{takaShown(c.sales_paisa)}</strong>
                <span className="num only-wide">
                  <Badge tone={cancelTone(c.cancel_percent)}>
                    {num(c.cancelled)} · {num(c.cancel_percent)}%
                  </Badge>
                </span>
                <span className="num only-wide">{taka(c.average_paisa)}</span>
              </div>
            ))}
          </section>
          <section className="card table-card">
            <h2 className="m-0! px-4 pt-3 pb-2">{t("Campaigns")}</h2>
            {report.campaigns.length === 0 ? (
              <p className="soft px-4 pb-3">{t("No order came with a campaign name. Add the link tags below to your adverts.")}</p>
            ) : (
              <>
                <div className="thead adcamp-grid" aria-hidden>
                  <span>{t("Campaign")}</span>
                  <span className="num">{t("Orders")}</span>
                  <span className="num">{t("Sales")}</span>
                  <span className="num">{t("Cancelled")}</span>
                </div>
                {report.campaigns.map((c) => (
                  <div key={c.channel + c.campaign} className="trow adcamp-grid">
                    <span className="min-w-0">
                      <strong className="block truncate">{c.campaign}</strong>
                      <span className="block truncate text-[13px] text-(--tx3)">
                        {channelName(c)}
                        <span className="only-narrow"> · {t("{n} orders", { n: c.orders })}</span>
                      </span>
                    </span>
                    <span className="num only-wide">{num(c.orders)}</span>
                    <strong className="num">{takaShown(c.sales_paisa)}</strong>
                    <span className="num only-wide">
                      <Badge tone={cancelTone(c.cancel_percent)}>
                        {num(c.cancelled)} · {num(c.cancel_percent)}%
                      </Badge>
                    </span>
                  </div>
                ))}
              </>
            )}
          </section>
        </div>
      )}
      <MetaSection report={report} onRate={onRate} />
      <details className="more mb-3">
        <summary>{t("How to tag your adverts")}</summary>
        <p className="soft">{t("Add this to the end of each advert's link (after a ? or &), so its orders are counted under the campaign:")}</p>
        <p>
          Facebook / Instagram: <code className="break-all">{LINK_TAGS.facebook}</code>
        </p>
        <p>
          Google: <code className="break-all">{LINK_TAGS.google}</code>
        </p>
        <p className="soft">{t(`Without Meta connected, record what you pay for adverts in Expenses as "Ads" to see the cost per order.`)}</p>
      </details>
    </>
  )
}

function MetaSection({ report, onRate }: { report: Report; onRate: () => void }) {
  const meta = report.meta
  if (!meta.connected) {
    return (
      <section className="card">
        <h2 className="m-0!">{t("Facebook / Instagram, from Meta")}</h2>
        <p className="mt-1! mb-0!">
          <Badge tone="warn">{t("Not connected")}</Badge>{" "}
          {t("Add {keys} on the server to see what each campaign cost. Until then the spend comes from Expenses › Ads.", { keys: both(meta.missing) })}
        </p>
      </section>
    )
  }
  if (meta.error) {
    return (
      <section className="card">
        <h2 className="m-0!">{t("Facebook / Instagram, from Meta")}</h2>
        <p className="mt-1! mb-0! text-(--bad)">{t("Meta said: {error}", { error: known(meta.error) })}</p>
      </section>
    )
  }
  const currency = meta.currency ?? ""
  const foreign = currency.toUpperCase() !== "BDT"
  return (
    <section className="card table-card">
      <div className="flex flex-wrap items-center gap-2 px-4 pt-3 pb-2">
        <h2 className="m-0! mr-auto">{t("Facebook / Instagram, from Meta")}</h2>
        <span className="soft">
          {meta.account_name} ({currency}) ·{" "}
          {t("{clicks} clicks · {shown} times shown · {times} on Facebook orders", { clicks: many(meta.clicks), shown: many(meta.impressions), times: times(meta.return_tenths) })}
          {(() => {
            const each = perClick(meta.spend_paisa, meta.clicks)
            return each === null ? null : <> · <strong>{t("{amount} a click", { amount: takaShown(each) })}</strong></>
          })()}
        </span>
      </div>
      {foreign && <RateForm currency={currency} rate={meta.rate_paisa ?? null} needed={meta.needs_rate} onDone={onRate} />}
      {meta.cut_off && <p className="soft px-4">{t("Meta has more than 1000 campaigns in these days; only the first 1000 are shown.")}</p>}
      {meta.campaigns.length === 0 ? (
        <p className="soft px-4 pb-3">{t("Meta shows no spend in these days.")}</p>
      ) : (
        <>
          <div className="thead admeta-grid" aria-hidden>
            <span>{t("Campaign")}</span>
            <span className="num">{t("Spent")}</span>
            <span className="num">{t("Clicks")}</span>
            <span className="num">{t("Meta says")}</span>
            <span className="num">{t("Real orders")}</span>
            <span className="num">{t("Real sales")}</span>
            <span className="num">{t("Return")}</span>
          </div>
          {meta.campaigns.map((c) => (
            <div key={c.campaign} className="trow admeta-grid">
              <span className="min-w-0">
                <strong className="block truncate">{c.campaign}</strong>
                <span className="block text-[13px] text-(--tx3)">
                  {foreign && digits(foreignShown(c.spend_hundredths, currency))}
                  <span className="only-narrow">
                    {foreign && " · "}
                    {c.real ? t("{n} orders stayed", { n: c.real.kept }) : t("no matching orders")}
                  </span>
                </span>
              </span>
              <strong className="num">{taka(c.spend_paisa)}</strong>
              <span className="num only-wide">{many(c.clicks)}</span>
              <span className="num only-wide">{t("{n} bought", { n: c.purchases })}</span>
              <span className="num only-wide">
                {c.real ? (
                  <>
                    {num(c.real.kept)} {c.real.cancelled > 0 && <Badge tone="warn">{t("{n} cancelled", { n: c.real.cancelled })}</Badge>}
                  </>
                ) : (
                  "—"
                )}
              </span>
              <span className="num only-wide">{c.real ? takaShown(c.real.sales_paisa) : "—"}</span>
              <span className="num only-wide">
                <Badge tone={timesTone(c.return_tenths)}>{times(c.return_tenths)}</Badge>
              </span>
            </div>
          ))}
          {meta.campaigns.some((c) => !c.real) && <p className="soft px-4 pb-3">{t(`"—": no Facebook order carried that campaign's name. Check the link tags of that advert.`)}</p>}
        </>
      )}
    </section>
  )
}

function RateForm({ currency, rate, needed, onDone }: { currency: string; rate: number | null; needed: boolean; onDone: () => void }) {
  const [open, setOpen] = useState(needed)
  const [typed, setTyped] = useState(rate ? paisaToTaka(rate) : "")
  const action = useAction()
  const paisa = takaToPaisa(typed)
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!paisa) return
    action.run(async () => {
      await post<Schemas["AdsRate"]>("/admin/ads/rate", { rate_paisa: paisa })
      toast(t("Saved: {amount} for 1 {currency}", { amount: takaShown(paisa), currency }))
      setOpen(false)
      onDone()
    })
  }
  if (!open) {
    return (
      <p className="soft px-4">
        {t("{amount} for 1 {currency}.", { amount: takaShown(rate ?? 0), currency })}{" "}
        <button type="button" className="link" onClick={() => setOpen(true)}>
          {t("Change")}
        </button>
      </p>
    )
  }
  return (
    <form className="flex flex-wrap items-end gap-2 px-4 pb-3" onSubmit={save}>
      {needed && <p className="m-0! w-full text-(--warn)">{t("Your ad account pays in {currency}. Type what 1 {currency} costs you in taka to see the spend in taka.", { currency })}</p>}
      <label className="field mb-0! w-[180px]">
        <span>{t("Taka for 1 {currency}", { currency })}</span>
        <input inputMode="decimal" autoFocus value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="122.50" />
      </label>
      <button type="submit" disabled={!paisa || paisa > 1_000_000 || action.busy}>
        {t("Save")}
      </button>
      {!needed && (
        <button type="button" className="quiet" onClick={() => setOpen(false)}>
          {t("Cancel")}
        </button>
      )}
      <Problem text={action.error} />
    </form>
  )
}

const EVENT_WORDS: Record<string, string> = {
  page_view: "Viewed a page",
  product_view: "Looked at a product",
  add_to_cart: "Added to cart",
  checkout_start: "Started checkout",
  order_complete: "Finished an order",
}

function Live() {
  const { data, error, again } = useLoad(() => get<Schemas["Visits"]>("/admin/visits"), [])
  useEffect(() => {
    const timer = setInterval(again, 15_000)
    return () => clearInterval(timer)
  }, [again])
  if (error) return <Problem text={error} />
  if (!data) return <Loading rows={3} />
  const top = Math.max(1, data.funnel[0]?.sessions ?? 1)
  return (
    <>
      <StatTabs
        label={t("Today")}
        value={null}
        items={[
          { key: "now", fixed: true, label: t("On the website now"), count: data.now, hint: t("in the last 5 minutes"), icon: Radio, tone: data.now > 0 ? "good" : "plain" },
          { key: "visitors", fixed: true, label: t("Visitors today"), count: data.visitors, hint: t.count(data.page_views, "{n} page viewed", "{n} pages viewed"), icon: Users, tone: "plain" },
          { key: "orders", fixed: true, label: t("Orders today"), count: data.orders, hint: t("{amount} of sales", { amount: takaShown(data.sales_paisa) }), icon: ShoppingBag, tone: "plain" },
        ]}
      />
      {data.visitors === 0 ? (
        <Nothing icon={Activity} title={t("No visits reported today")}>
          {t("The website reports visits once it is set up to send them (POST /store/analytics). This page refreshes itself.")}
        </Nothing>
      ) : (
        <div className="grid gap-x-4 xl:grid-cols-2">
          <section className="card">
            <h2 className="m-0! mb-2!">{t("How far visitors got today")}</h2>
            {data.funnel.map((step) => (
              <div key={step.step} className="mb-2">
                <div className="flex justify-between text-[14px]">
                  <span>{STEPS[step.step] ? t(STEPS[step.step] ?? step.label) : step.label}</span>
                  <strong className="tabular-nums">{num(step.sessions)}</strong>
                </div>
                <div className="h-2 rounded-full bg-(--hv)">
                  <div className="h-2 rounded-full bg-(--acc)" style={{ width: `${Math.round((step.sessions * 100) / top)}%` }} />
                </div>
              </div>
            ))}
            <p className="soft mb-0!">{t("Orders and sales come from the orders themselves, not from what the website reports.")}</p>
          </section>
          <section className="card table-card">
            <h2 className="m-0! px-4 pt-3 pb-2">{t("Pages viewed most today")}</h2>
            <div className="thead visits-grid" aria-hidden>
              <span>{t("Page")}</span>
              <span className="num">{t("Views")}</span>
              <span className="num">{t("Visitors")}</span>
            </div>
            {data.pages.map((p) => (
              <div key={p.path} className="trow visits-grid">
                <span className="min-w-0 truncate" title={p.path}>
                  {p.path}
                </span>
                <span className="num">{num(p.views)}</span>
                <span className="num only-wide">{num(p.visitors)}</span>
              </div>
            ))}
          </section>
        </div>
      )}
      {data.latest.length > 0 && (
        <section className="card table-card">
          <h2 className="m-0! flex items-center gap-2 px-4 pt-3 pb-2">
            <Eye size={16} aria-hidden /> {t("Latest")}
          </h2>
          {data.latest.map((e, i) => (
            <div key={i} className="trow visits-grid">
              <span className="min-w-0 truncate">
                <strong>{EVENT_WORDS[e.type] ? t(EVENT_WORDS[e.type] ?? e.type) : e.type}</strong> <span className="text-(--tx3)">{e.path ?? ""}</span>
              </span>
              <span className="num text-(--tx3)">{digits(dhakaShown(e.at).split(", ")[1] ?? "")}</span>
              <span className="num only-wide text-(--tx3)">{[e.referrer, e.country_code?.toUpperCase()].filter(Boolean).join(" · ")}</span>
            </div>
          ))}
        </section>
      )}
    </>
  )
}
