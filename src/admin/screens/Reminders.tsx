// Reminders (spec/08 §2.9): who is about to run out of something they had delivered, reminding them (an SMS through
// the shop's queue, WhatsApp, or a call), notes and follow-ups, everyone who bought, how long products last, and the
// daily automatic SMS.

import { AlarmClock, BellRing, CheckCircle2, Download, Hourglass, MessageCircle, Phone, Send, Users } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, post, type Schemas } from "../api"
import { Badge, Drawer, Loading, Nothing, PageHead, Pager, Search, StatTabs, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { saveBlob } from "../logic/download"
import { paisaToTaka, takaShown } from "../logic/money"
import { digits, known, locale, words as wordsOf } from "../lang"
import { csvFile, dhakaDay, HOW, phoneForSheet, runsOut, STATUS, whatsapp } from "../logic/reminders"
import { Field, Problem, useAction, useLoad } from "../ui"

const t = wordsOf("reminders")

type Read = Schemas["RemindersRead"]
type Line = Schemas["ReminderLine"]
type Customer = Schemas["ReminderCustomer"]
type Tab = "now" | "reminded" | "later" | "customers" | "lasts"

const PAGE = 50
const day = (at: string) => new Date(at).toLocaleDateString(locale(), { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" })
const dateOnly = (d: string) => new Date(`${d}T00:00:00+06:00`).toLocaleDateString(locale(), { timeZone: "Asia/Dhaka", day: "numeric", month: "short" })

/** Records what was done; one key per press, so a retry after a lost answer is not counted twice. */
/** How long until it runs out, in the screen's language (the tone is `runsOut`'s). */
const outText = (daysLeft: number) =>
  daysLeft === 0 ? t("Runs out today") : daysLeft < 0 ? t.count(-daysLeft, "Ran out {n} day ago", "Ran out {n} days ago") : t.count(daysLeft, "{n} day left", "{n} days left")
const how = (key: string) => {
  const said = HOW[key]
  return said ? t(said) : key
}
const standing = (key: string) => {
  const status = STATUS[key]
  return status ? { text: t(status.text), tone: status.tone } : { text: key, tone: "plain" as const }
}

const contact = (body: Record<string, unknown>) => post<Schemas["ReminderContactDone"]>("/admin/reminders", { key: newKey(), ...body })

export function Reminders() {
  const [tab, setTab] = useState<Tab>("now")
  const [words, setWords] = useState("")
  const [where, setWhere] = useState("")
  const [sort, setSort] = useState("")
  const [bought, setBought] = useState("")
  // ticked customers, by phone, kept while the pages and the search change
  const [ticked, setTicked] = useState<Map<string, Customer>>(new Map())
  const [offset, setOffset] = useState(0)
  const [phone, setPhone] = useState<string | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const listTab = tab === "lasts" ? "now" : tab
  const query = new URLSearchParams({ tab: listTab, limit: String(PAGE), offset: String(offset) })
  if (words) query.set("q", words)
  if (where && tab === "customers") query.set("where", where)
  if (sort && tab === "customers") query.set("sort", sort)
  if (bought && tab === "customers") query.set("bought", bought)
  const { data, error, again } = useLoad(() => get<Read>(`/admin/reminders?${query}`), [listTab, words, where, sort, bought, offset])
  const c = data?.counts
  const pick = (next: Tab) => (setTab(next), setOffset(0), setWhere(""))

  return (
    <>
      <PageHead title={t("Reminders")} icon={BellRing} sub={t("Customers about to run out of something they bought. Remind them and they come back.")} />
      <div className="row">
        {/* the automatic SMS says how it is set, and is where it is changed */}
        <button type="button" className="quiet" aria-label={t("Settings")} onClick={() => setSettingsOpen(true)}>
          {data ? (data.settings.auto ? t.count(data.settings.days_before, "Auto SMS · {n} day before", "Auto SMS · {n} days before") : t("Auto SMS off")) : t("Settings")}
        </button>
        <button type="button" className="quiet" onClick={() => pick("lasts")}>
          <Hourglass size={15} aria-hidden /> {c?.missing ? t("How long products last · {n} not set", { n: c.missing }) : t("How long products last")}
        </button>
      </div>
      {data && !data.sms.connected && (
        <p className="card m-0! mb-3! border-(--warn)! text-(--warn)">
          {t("SMS is not connected: add {key} on the server. Until then use WhatsApp or call; the automatic SMS waits.", { key: data.sms.needs ?? "" })}
        </p>
      )}
      <StatTabs<Tab>
        label={t("Lists")}
        value={tab}
        onChange={pick}
        items={[
          { key: "now", label: t("Remind now"), count: c?.now ?? "…", hint: t("about to run out"), icon: AlarmClock, tone: c?.now ? "bad" : "good" },
          { key: "reminded", label: t("Reminded"), count: c?.reminded ?? "…", hint: t("waiting to buy again"), icon: CheckCircle2, tone: "good" },
          { key: "later", label: t("Later"), count: c?.later ?? "…", hint: t("still have plenty"), icon: Hourglass, tone: "plain" },
          { key: "customers", label: t("All customers"), count: c?.customers ?? "…", hint: c?.due ? t("{n} to call today", { n: c.due }) : t("everyone who bought"), icon: Users, tone: c?.due ? "warn" : "plain" },
        ]}
      />
      {data && data.came_back.reminded > 0 && tab !== "lasts" && (
        <p className="soft">
          {t("{returned} of {reminded} reminded customers bought again (last 90 days).", { returned: data.came_back.returned, reminded: data.came_back.reminded })}
        </p>
      )}
      {tab === "lasts" ? (
        <Lasts onChanged={again} />
      ) : (
        <>
          <div className="row">
            <Search label={t("Mobile number, name or product")} focus onSearch={(value) => (setWords(value), setOffset(0))} />
            {tab === "customers" && (
              <>
                <select aria-label={t("Show")} className="w-auto!" value={where} onChange={(e) => (setWhere(e.target.value), setOffset(0))}>
                  <option value="">{t("Everyone")}</option>
                  <option value="repeat">{t("Bought more than once")}</option>
                  <option value="due">{t("Follow-up due ({n})", { n: c?.due ?? 0 })}</option>
                  <option value="quiet">{t("Not contacted in 30 days")}</option>
                </select>
                <select aria-label={t("Bought where")} className="w-auto!" value={bought} onChange={(e) => (setBought(e.target.value), setOffset(0))}>
                  <option value="">{t("Website and counter")}</option>
                  <option value="website">{t("Bought on the website")}</option>
                  <option value="counter">{t("Bought at the counter")}</option>
                </select>
                <select aria-label={t("Order")} className="w-auto!" value={sort} onChange={(e) => setSort(e.target.value)}>
                  <option value="">{t("Newest buyer first")}</option>
                  <option value="spent">{t("Spent the most first")}</option>
                  <option value="orders">{t("Most orders first")}</option>
                </select>
              </>
            )}
            {data && <span className="soft">{t("{n} shown", { n: data.count })}</span>}
          </div>
          <Problem text={error} />
          {!data && !error && <Loading />}
          {data && tab !== "customers" && (
            <Lines
              tab={tab}
              lines={data.lines}
              smsOn={data.sms.connected}
              missing={c?.missing ?? 0}
              onOpen={setPhone}
              onLasts={() => pick("lasts")}
              onDone={again}
            />
          )}
          {data && tab === "customers" && ticked.size > 0 && (
            <div className="row">
              <button type="button" onClick={() => download([...ticked.values()])}>
                <Download size={15} aria-hidden /> {t.count(ticked.size, "Download {n} ticked customer (CSV)", "Download {n} ticked customers (CSV)")}
              </button>
              <button type="button" className="quiet" onClick={() => setTicked(new Map())}>
                {t("Clear ticks")}
              </button>
            </div>
          )}
          {data && tab === "customers" && <Customers rows={data.customers} ticked={ticked} onTicked={setTicked} onOpen={setPhone} />}
          {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
        </>
      )}
      {phone && <Card phone={phone} smsOn={!!data?.sms.connected} onClose={() => setPhone(null)} onChanged={again} />}
      {settingsOpen && data && <SettingsPanel now={data.settings} onClose={() => setSettingsOpen(false)} onSaved={again} />}
    </>
  )
}

function Reach({ line, smsOn, onDone }: { line: Line; smsOn: boolean; onDone: () => void }) {
  const action = useAction()
  const say = (how: string, done: string) =>
    action.run(async () => {
      await contact({ phone: line.phone, how, product_id: line.product_id, order_id: line.order_id })
      toast(done)
      onDone()
    })
  return (
    <span className="reminders-actions">
      {line.can_sms && smsOn && (
        <button type="button" disabled={action.busy} onClick={() => say("sms", t("Reminder SMS queued"))}>
          <Send size={14} aria-hidden /> {t("Send SMS")}
        </button>
      )}
      <a className="button quiet" href={whatsapp(line.phone, line.message)} target="_blank" rel="noreferrer" onClick={() => say("whatsapp", t("Marked as reminded"))}>
        <MessageCircle size={14} aria-hidden /> WhatsApp
      </a>
      <button type="button" className="quiet" disabled={action.busy} onClick={() => say("call", t("Marked as called"))}>
        <Phone size={14} aria-hidden /> {t("I called")}
      </button>
      {action.error && <span className="block text-[12px] text-(--bad)">{known(action.error)}</span>}
    </span>
  )
}

function Lines({ tab, lines, smsOn, missing, onOpen, onLasts, onDone }: { tab: Tab; lines: Line[]; smsOn: boolean; missing: number; onOpen: (phone: string) => void; onLasts: () => void; onDone: () => void }) {
  if (lines.length === 0)
    return (
      <Nothing icon={BellRing} title={tab === "now" ? t("Nobody needs a reminder today") : tab === "reminded" ? t("Nobody reminded yet") : t("Nothing here")}>
        {t("Reminders come from delivered orders of products that have “how long it lasts”.")}
        {missing > 0 && (
          <button type="button" className="quiet mt-2" onClick={onLasts}>
            {t.count(missing, "{n} product has no “lasts about” yet", "{n} products have no “lasts about” yet")}
          </button>
        )}
      </Nothing>
    )
  return (
    <div className="card table-card ui-reset enter">
      <div className="thead reminders-grid" aria-hidden>
        <span>{t("Customer")}</span>
        <span>{t("Product")}</span>
        <span>{t("Runs out")}</span>
        <span>{t("Bought")}</span>
        <span>{t("Reached")}</span>
        <span>{tab === "later" ? "" : t("Get in touch")}</span>
      </div>
      {lines.map((line) => {
        const out = runsOut(line.days_left)
        return (
          <div key={`${line.phone}-${line.product_id}`} className="trow reminders-grid">
            <button type="button" className="min-w-0 border-0! bg-transparent! p-0! text-left" onClick={() => onOpen(line.phone)}>
              <span className="block truncate font-medium text-(--acc)">{line.name || line.phone}</span>
              <span className="block text-[12.5px] text-(--tx3) tabular-nums">{line.phone}</span>
            </button>
            <span className="min-w-0 truncate">{line.title}</span>
            <span>
              <Badge tone={out.tone}>{outText(line.days_left)}</Badge>
            </span>
            <span className="only-wide text-[12.5px] text-(--tx2)">
              {t("{day} · {n} pcs · {times}×", { day: dateOnly(line.bought_on), n: line.quantity, times: line.times })}
            </span>
            <span className="only-wide">
              {line.contacted ? (
                <span className="text-[12.5px]">
                  <Badge tone="good">{how(line.contacted.how)}</Badge> {day(line.contacted.at)}
                  {line.contacted.by === null && ` · ${t("auto")}`}
                </span>
              ) : (
                <Badge>{t("Not yet")}</Badge>
              )}
            </span>
            <span>{tab !== "later" && <Reach line={line} smsOn={smsOn} onDone={onDone} />}</span>
          </div>
        )
      })}
    </div>
  )
}

/** The ticked customers as a CSV file a spreadsheet opens: a call list to take away. */
function download(rows: Customer[]) {
  const lines = [
    [t("Name"), t("Mobile number"), t("Orders"), t("Spent (৳)"), t("Last bought"), t("Bought at")],
    ...rows.map((c) => [c.name, phoneForSheet(c.phone), c.orders, paisaToTaka(c.spent_paisa), dhakaDayOf(c.last_at), boughtAt(c)]),
  ]
  saveBlob(new Blob([csvFile(lines)], { type: "text/csv;charset=utf-8" }), `customers-${dhakaDay()}.csv`)
}

const dhakaDayOf = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date(at))
const boughtAt = (c: Customer) => (c.web_orders > 0 && c.counter_sales > 0 ? t("Website and counter") : c.counter_sales > 0 ? t("Counter") : t("Website"))

function Customers({ rows, ticked, onTicked, onOpen }: { rows: Customer[]; ticked: Map<string, Customer>; onTicked: (ticked: Map<string, Customer>) => void; onOpen: (phone: string) => void }) {
  if (rows.length === 0) return <Nothing icon={Users} title={t("No customer matches")} />
  const all = rows.every((c) => ticked.has(c.phone))
  const tick = (c: Customer) => {
    const next = new Map(ticked)
    if (next.has(c.phone)) next.delete(c.phone)
    else next.set(c.phone, c)
    onTicked(next)
  }
  const tickAll = () => {
    const next = new Map(ticked)
    for (const c of rows) {
      if (all) next.delete(c.phone)
      else next.set(c.phone, c)
    }
    onTicked(next)
  }
  return (
    <div className="card table-card ui-reset enter">
      <div className="thead crm-customers-grid">
        <label className="crm-tick">
          <input type="checkbox" checked={all} onChange={tickAll} aria-label={t("Tick everyone shown")} />
        </label>
        <span aria-hidden>{t("Customer")}</span>
        <span>{t("Status")}</span>
        <span className="num">{t("Spent")}</span>
        <span className="num">{t("Orders")}</span>
        <span>{t("Last contact")}</span>
        <span className="num">{t("Last bought")}</span>
      </div>
      {rows.map((c) => {
        const status = standing(c.status)
        return (
          <div key={c.phone} className="trow crm-customers-grid">
            <label className="crm-tick">
              <input type="checkbox" checked={ticked.has(c.phone)} onChange={() => tick(c)} aria-label={t("Tick {name}", { name: c.name || c.phone })} />
            </label>
            <button type="button" onClick={() => onOpen(c.phone)} className="min-w-0 border-0! bg-transparent! p-0! text-left">
              <span className="block truncate font-medium text-(--acc)">{c.name || c.phone}</span>
              <span className="block text-[12.5px] text-(--tx3) tabular-nums">
                {c.phone}
                {c.counter_sales > 0 && ` · ${c.web_orders > 0 ? t("website and counter") : t("counter")}`}
              </span>
            </button>
            <span>
              <Badge tone={status.tone}>{status.text}</Badge>
              {c.follow_up && <span className="block text-[12px] text-(--tx3)">{dateOnly(c.follow_up)}</span>}
            </span>
            <span className="num">
              {takaShown(c.spent_paisa)}
              <span className="block text-[12px] text-(--tx3)">{t("{n} pcs", { n: c.pieces })}</span>
            </span>
            <span className="only-wide num">{digits(String(c.orders))}</span>
            <span className="only-wide text-[12.5px]">{c.last_contact ? `${how(c.last_contact.how)} ${day(c.last_contact.at)}` : t("Never")}</span>
            <span className="only-wide num text-(--tx3)">{day(c.last_at)}</span>
          </div>
        )
      })}
    </div>
  )
}

function Card({ phone, smsOn, onClose, onChanged }: { phone: string; smsOn: boolean; onClose: () => void; onChanged: () => void }) {
  const { data, error, again } = useLoad(() => get<Schemas["ReminderCard"]>(`/admin/reminders/customer?phone=${encodeURIComponent(phone)}`), [phone])
  const [note, setNote] = useState("")
  const action = useAction()
  const say = (body: Record<string, unknown>, done: string) =>
    action.run(async () => {
      await contact({ phone, ...body })
      toast(done)
      again()
      onChanged()
    })
  const addNote = (event: FormEvent) => {
    event.preventDefault()
    if (!note.trim()) return
    void say({ how: "note", note: note.trim() }, t("Note saved")).then((ok) => ok && setNote(""))
  }
  const c = data?.customer
  return (
    <Drawer title={c?.name || phone} sub={phone} onClose={onClose}>
      <Problem text={error || action.error} />
      {!data && !error && <Loading rows={2} />}
      {c && data && (
        <>
          <div className="row">
            <Badge tone={standing(c.status).tone}>{standing(c.status).text}</Badge>
            <span className="soft">
              {t("Spent {amount} · {orders} orders · {n} pcs", { amount: takaShown(c.spent_paisa), orders: c.orders, n: c.pieces })}
            </span>
          </div>
          <p className="soft">
            {t("Last bought {day}", { day: day(c.last_at) })} · {c.last_contact ? `${how(c.last_contact.how)} ${day(c.last_contact.at)}` : t("never contacted")}
          </p>
          <div className="row">
            <a className="button quiet" href={`tel:${phone}`}>
              <Phone size={15} aria-hidden /> {t("Call")}
            </a>
            <a className="button quiet" href={`https://wa.me/88${phone}`} target="_blank" rel="noreferrer">
              <MessageCircle size={15} aria-hidden /> WhatsApp
            </a>
            {c.stopped ? (
              <button type="button" className="quiet" disabled={action.busy} onClick={() => say({ how: "resume" }, t("Reminders on again"))}>
                {t("Remind again")}
              </button>
            ) : (
              <button type="button" className="quiet" disabled={action.busy} onClick={() => say({ how: "stop" }, t("Reminders stopped"))}>
                {t("Stop reminders")}
              </button>
            )}
          </div>
          {c.stopped && <p className="soft">{t("This customer asked not to be reminded.")}</p>}

          <h2 className="mt-4!">{t("Follow up")}</h2>
          <div className="row">
            {c.follow_up && <Badge tone={c.status === "due" ? "bad" : "plain"}>{t("On {day}", { day: dateOnly(c.follow_up) })}</Badge>}
            {([
              [1, "Tomorrow"],
              [3, "In 3 days"],
              [7, "In a week"],
            ] as const).map(([plus, label]) => (
              <button key={plus} type="button" className="chip" disabled={action.busy} onClick={() => say({ how: "followup", due_on: dhakaDay(plus) }, t("Follow-up set for {day}", { day: dateOnly(dhakaDay(plus)) }))}>
                {t(label)}
              </button>
            ))}
            {c.follow_up && (
              <button type="button" className="chip" disabled={action.busy} onClick={() => say({ how: "followup", due_on: null }, t("Follow-up cleared"))}>
                {t("Clear")}
              </button>
            )}
          </div>

          <h2 className="mt-4!">{t("On their shelf")}</h2>
          {data.shelf.length === 0 && <p className="soft">{t("Nothing with “how long it lasts” delivered to them.")}</p>}
          {data.shelf.map((line) => {
            const out = runsOut(line.days_left)
            return (
              <div key={line.product_id} className="border-b border-(--bd) py-2">
                <div className="row between">
                  <span className="min-w-0 truncate">{line.title}</span>
                  <Badge tone={out.tone}>{outText(line.days_left)}</Badge>
                </div>
                {!line.stopped && <Reach line={line} smsOn={smsOn} onDone={() => (again(), onChanged())} />}
              </div>
            )
          })}

          <h2 className="mt-4!">{t("Notes and what was said")}</h2>
          <form onSubmit={addNote}>
            <Field label={t("Note (Enter saves)")}>
              <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </form>
          {data.log.map((row) => (
            <div key={row.id} className="border-b border-(--bd) py-1.5 text-[13px]">
              <strong>{how(row.how)}</strong>
              {row.product && ` · ${row.product}`}
              {row.due_on && ` · ${dateOnly(row.due_on)}`}
              {row.note && <span className="block whitespace-pre-wrap">{row.note}</span>}
              <span className="block text-(--tx3)">
                {row.by ?? t("automatic")} · {day(row.created_at)}
              </span>
            </div>
          ))}

          <h2 className="mt-4!">{t("Last orders")}</h2>
          {data.recent.map((o) => (
            <a key={o.id} href={`#/orders/${o.id}`} className="trow flex! justify-between">
              <span>
                #{o.number} · {day(o.created_at)} · {t("{n} pcs", { n: o.pieces })} {o.status === "cancelled" && <Badge tone="bad">{t("Cancelled")}</Badge>}
              </span>
              <span className="num">{takaShown(o.total_paisa)}</span>
            </a>
          ))}
        </>
      )}
    </Drawer>
  )
}

function Lasts({ onChanged }: { onChanged: () => void }) {
  const [words, setWords] = useState("")
  const { data, error, again } = useLoad(() => get<Schemas["ReminderLasts"]>(`/admin/reminders/lasts${words ? `?q=${encodeURIComponent(words)}` : ""}`), [words])
  const action = useAction()
  const save = (id: string, typed: string, before: number | null | undefined) => {
    const days = typed.trim() === "" ? null : Number(typed)
    if (days === (before ?? null)) return
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > 730)) return toast(t("One piece lasts 1 to 730 days"), true)
    void action.run(async () => {
      await post("/admin/reminders/lasts", { product_id: id, days })
      toast(t("Saved"))
      again()
      onChanged()
    })
  }
  return (
    <>
      <p className="soft">{t("How many days one piece lasts a customer. Leave it empty for products people do not run out of.")}</p>
      <div className="row">
        <Search label={t("Search a product")} focus onSearch={setWords} />
        {data && <span className="soft">{t("{filled} set · {missing} sold without it", { filled: data.filled, missing: data.missing })}</span>}
      </div>
      <Problem text={error || action.error} />
      {!data && !error && <Loading />}
      {data && data.items.length === 0 && <Nothing icon={CheckCircle2} title={words ? t("No product matches") : t("Every product has it")} />}
      {!!data?.items.length && (
        <div className="card table-card ui-reset enter">
          {data.items.map((item, i) => (
            <label key={item.id} className="trow lasts-grid">
              <span className="min-w-0">
                <span className="block truncate font-medium">{item.title}</span>
                <span className="block text-[12px] text-(--tx3)">{t("{n} sold", { n: item.sold })}</span>
              </span>
              <input
                type="number"
                min={1}
                max={730}
                inputMode="numeric"
                aria-label={t("Days one piece of {product} lasts", { product: item.title })}
                defaultValue={item.days ?? ""}
                placeholder={t("days")}
                onBlur={(e) => save(item.id, e.target.value, item.days)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return
                  e.preventDefault()
                  const boxes = document.querySelectorAll<HTMLInputElement>(".lasts-grid input")
                  boxes[i + 1]?.focus() ?? e.currentTarget.blur()
                }}
              />
            </label>
          ))}
        </div>
      )}
    </>
  )
}

function SettingsPanel({ now, onClose, onSaved }: { now: Schemas["ReminderSettings"]; onClose: () => void; onSaved: () => void }) {
  const [auto, setAuto] = useState(now.auto)
  const [days, setDays] = useState(String(now.days_before))
  const [counter, setCounter] = useState(now.counter_sms)
  const action = useAction()
  const n = Number(days)
  const ok = days.trim() !== "" && Number.isInteger(n) && n >= 0 && n <= 30
  const save = (event: FormEvent) => {
    event.preventDefault()
    if (!ok) return
    void action.run(async () => {
      await post("/admin/reminders/settings", { auto, days_before: n, counter_sms: counter })
      toast(t("Reminder settings saved"))
      onSaved()
      onClose()
    })
  }
  return (
    <Drawer title={t("Reminder settings")} onClose={onClose}>
      <form onSubmit={save}>
        <label className="row">
          <input type="checkbox" className="w-auto!" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> {t("Send the SMS automatically (every day at 11 am, only to customers who agreed to SMS)")}
        </label>
        <Field label={t("Remind how many days before it runs out (0 to 30)")}>
          <input inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} aria-invalid={!ok} />
        </Field>
        <label className="row">
          <input type="checkbox" className="w-auto!" checked={counter} onChange={(e) => setCounter(e.target.checked)} /> {t("Also text customers from the counter")}
        </label>
        <p className="soft">{t("Counter sales are not recorded yet, so this has no effect until the counter is built.")}</p>
        <Problem text={action.error} />
        <button type="submit" disabled={action.busy || !ok}>
          {t("Save")}
        </button>
      </form>
    </Drawer>
  )
}
