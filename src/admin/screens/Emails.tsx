// E-mails and SMS (spec/08 §2.12, spec/02 E20): what the shop sends by itself, the wording of each message (edited
// here, with placeholders, a live preview and a test to yourself), whether SMS, e-mail and Telegram are connected, and
// the send log with "try again".

import { AlertTriangle, CheckCircle2, Clock, Mail, MessageSquare, Monitor, RotateCcw, Send, Smartphone, XCircle } from "lucide-react"
import { useEffect, useRef, useState } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Badge, Drawer, Loading, Nothing, PageHead, Pager, Segmented, StatTabs, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { getLang, known, when as shownAt, words } from "../lang"
import { cn } from "../lib/utils"
import { insertAt, SENT } from "../logic/reminders"
import { Field, FieldError, Problem, Sure, useAction, useLoad } from "../ui"
import { EmailDesign } from "./EmailDesign"

const t = words("messages")

type Read = Schemas["MessagesRead"]
type Template = Schemas["MessageTemplate"]
type Preview = Schemas["MessagePreview"]
type Logged = Schemas["MessageLogged"]
type View = "wording" | "design" | "log"
type Status = "all" | "waiting" | "sent" | "not_connected" | "failed"

const PAGE = 50
const CHANNEL: Record<string, string> = { sms: "SMS", email: "E-mail", telegram: "Telegram", meta: "Meta purchase event" }
const channel = (key: string) => {
  const name = CHANNEL[key]
  return name ? t(name) : key
}
const sent = (status: string) => {
  const state = SENT[status]
  return state ? t(state.text) : status
}
const when = (at: string) => shownAt(at, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

export function Emails() {
  const { data, error, again } = useLoad(() => get<Read>("/admin/messages"), [])
  const [view, setView] = useState<View>("wording")

  return (
    <>
      <PageHead title={t("E-mails and SMS")} icon={Mail} sub={t("What the shop sends by itself: to customers when they order, and to you when something needs you. Change the wording here.")} />
      <Problem text={error} />
      {!data && !error && <Loading rows={2} />}
      {data && <Channels channels={data.channels} />}
      <div className="row">
        <Segmented<View>
          label={t("Show")}
          value={view}
          onChange={setView}
          options={[
            ["wording", t("What the shop sends")],
            ["design", t("E-mail design")],
            ["log", t("Send log")],
          ]}
        />
      </div>
      {data && view === "wording" && <Wording read={data} onSaved={again} />}
      {data && view === "design" && <EmailDesign key={JSON.stringify(data.design)} read={data} onSaved={again} />}
      {data && view === "log" && <Log onChanged={again} />}
    </>
  )
}

function Channels({ channels }: { channels: Schemas["MessageChannel"][] }) {
  const off = channels.filter((c) => !c.connected)
  return (
    <section className="card flex flex-wrap items-center gap-x-5 gap-y-2">
      {channels.map((c) => (
        <span key={c.channel} className="inline-flex items-center gap-1.5">
          {c.connected ? <CheckCircle2 size={16} className="text-(--good)" aria-hidden /> : <AlertTriangle size={16} className="text-(--warn)" aria-hidden />}
          <strong>{channel(c.channel)}</strong>
          <span className="soft">{c.connected ? t("connected ({via})", { via: c.via ?? "" }) : t("not connected")}</span>
        </span>
      ))}
      {off.length > 0 && (
        <p className="m-0! basis-full text-[13px] text-(--warn)">
          {off.map((c) => t("Not connected: add {key} on the server.", { key: c.needs ?? "" })).join(" ")} {t("Until then nothing goes out; the log shows what would have been sent.")}
        </p>
      )}
    </section>
  )
}

function Wording({ read, onSaved }: { read: Read; onSaved: () => void }) {
  const [key, setKey] = useState(read.templates[0]?.key ?? "")
  const chosen = read.templates.find((t) => t.key === key) ?? read.templates[0]
  const groups: [string, Template[]][] = [
    ["E-mails to customers", read.templates.filter((t) => t.channel === "email")],
    ["SMS to customers", read.templates.filter((t) => t.channel === "sms")],
  ]
  return (
    <div className="emails-layout">
      <nav className="card table-card ui-reset" aria-label={t("Messages")}>
        {groups.map(([label, list]) => (
          <div key={label}>
            <div className="table-day">{t(label)}</div>
            {list.map((one) => (
              <button key={one.key} type="button" aria-pressed={one.key === chosen?.key} onClick={() => setKey(one.key)} className={cn("trow emails-pick w-full text-left", one.key === chosen?.key && "bg-(--acc2)")}>
                <span className="min-w-0">
                  <span className="block truncate font-medium">{known(one.label)}</span>
                  <span className="block truncate text-[12px] text-(--tx3)">{known(one.when)}</span>
                </span>
                <span className="flex gap-1">
                  {!one.enabled && <Badge tone="warn">{t("Off")}</Badge>}
                  {one.changed && <Badge>{t("Own wording")}</Badge>}
                </span>
              </button>
            ))}
          </div>
        ))}
      </nav>
      {chosen && <Editor key={chosen.key + (chosen.changed ? "c" : "s") + chosen.body.length} template={chosen} filled={read.design.filled} onSaved={onSaved} />}
    </div>
  )
}

/** What a button can do, and the shop detail it needs. */
const BUTTONS: [string, string, string?][] = [
  ["none", "No button"],
  ["facebook", "Open our Facebook page", "facebook"],
  ["whatsapp", "Message us on WhatsApp", "whatsapp"],
  ["call", "Call us", "phone"],
  ["link", "Open a web address"],
]

function Editor({ template, filled, onSaved }: { template: Template; /** The shop details a button can use. */ filled: string[]; onSaved: () => void }) {
  const email = template.channel === "email"
  const [subject, setSubject] = useState(template.subject)
  const [body, setBody] = useState(template.body)
  const [enabled, setEnabled] = useState(template.enabled)
  const [preview, setPreview] = useState<Preview>(template.preview)
  const [wrong, setWrong] = useState("")
  const [width, setWidth] = useState<"wide" | "phone">("wide")
  const savedExtras = { heading: template.heading, button: template.button, button_label: template.button_label, button_url: template.button_url }
  const [extras, setExtras] = useState(savedExtras)
  const setExtra = (part: Partial<typeof savedExtras>) => setExtras((now) => ({ ...now, ...part }))
  const box = useRef<HTMLTextAreaElement>(null)
  const action = useAction(["heading", "button", "button_label", "button_url"])
  const typedExtras = JSON.stringify(extras)
  const changed = subject !== template.subject || body !== template.body || enabled !== template.enabled || typedExtras !== JSON.stringify(savedExtras)

  // the preview follows the typing, a moment after it stops
  useEffect(() => {
    if (!body.trim()) return
    const timer = setTimeout(() => {
      post<Preview>("/admin/messages/preview", { key: template.key, subject, body, ...(JSON.parse(typedExtras) as object) }).then(
        (shown) => (setPreview(shown), setWrong("")),
        (problem: Error) => setWrong(problem.message),
      )
    }, 350)
    return () => clearTimeout(timer)
  }, [subject, body, typedExtras, template.key])

  const put = (name: string) => {
    const el = box.current
    const start = el?.selectionStart ?? body.length
    const end = el?.selectionEnd ?? body.length
    const next = insertAt(body, start, end, name)
    setBody(next.text)
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(next.cursor, next.cursor)
    })
  }
  const save = () =>
    action.run(async () => {
      await post(`/admin/messages/templates/${template.key}`, { subject, body, enabled, ...extras })
      toast(enabled ? t("Wording saved") : t("Saved. This message is switched off."))
      onSaved()
    })
  const standard = () =>
    action.run(async () => {
      await remove(`/admin/messages/templates/${template.key}`)
      toast(t("Back to the standard wording"))
      onSaved()
    })
  const test = () =>
    action.run(async () => {
      const done = await post<Schemas["MessageTestQueued"]>(`/admin/messages/templates/${template.key}/test`, { key: newKey() })
      toast(
        done.connected
          ? t("Test queued to {to}", { to: done.to })
          : email
            ? t("Test recorded for {to}. Nothing is sent until e-mail is connected.", { to: done.to })
            : t("Test recorded for {to}. Nothing is sent until SMS is connected.", { to: done.to }),
      )
    })
  return (
    <section className="card min-w-0">
      <div className="row between">
        <span className="min-w-0">
          <strong className="block text-[16px]">
            {channel(template.channel)} · {known(template.label)}
          </strong>
          <span className="soft">{t("Goes out when: {when}.", { when: getLang() === "en" ? template.when.toLowerCase() : known(template.when) })}</span>
        </span>
        {template.can_switch_off ? (
          <label className="row m-0!">
            <input type="checkbox" className="w-auto!" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> {t("Send this message")}
          </label>
        ) : (
          <span className="soft">{t("Sent when you ask for it")}</span>
        )}
      </div>
      <div className="emails-edit">
        <div className="min-w-0">
          {email && (
            <Field label={t("Subject")}>
              <input value={subject} maxLength={200} onChange={(e) => setSubject(e.target.value)} />
            </Field>
          )}
          <Field label={email ? t("Message (a blank line starts a new paragraph)") : t("Message")}>
            <textarea ref={box} rows={email ? 12 : 5} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} aria-invalid={!!wrong} />
          </Field>
          <Problem text={wrong} />
          <div className="soft mb-1">{t("Tap to put in, where the cursor is:")}</div>
          <div className="flex flex-wrap gap-1.5">
            {template.placeholders.map((p) => (
              <button key={p.name} type="button" className="chip" title={p.about} onClick={() => put(p.name)}>
                {`{${p.name}}`}
              </button>
            ))}
          </div>
          {!email && (
            <p className="soft tabular-nums">
              {t.count(preview.parts, "{letters} letters · {n} SMS part", "{letters} letters · {n} SMS parts", { letters: preview.letters })}{" "}
              {preview.unicode ? t("(Bangla: 70 letters a part)") : t("(160 letters a part)")}
            </p>
          )}
          {email && (
            <details className="emails-more" open={template.heading !== "" || template.button !== "none"}>
              <summary>{t("Heading and button (optional)")}</summary>
              <Field label={t("Big heading above the message")}>
                <input value={extras.heading} maxLength={200} onChange={(e) => setExtra({ heading: e.target.value })} {...action.box("heading")} />
              </Field>
              <FieldError of={action} name="heading" />
              <Field label={t("Button under the message")}>
                <select value={extras.button} onChange={(e) => setExtra({ button: e.target.value })} {...action.box("button")}>
                  {BUTTONS.map(([value, name, needs]) => (
                    <option key={value} value={value} disabled={!!needs && !filled.includes(needs)}>
                      {t(name)}
                      {needs && !filled.includes(needs) ? ` (${t("add it in Shop details")})` : ""}
                    </option>
                  ))}
                </select>
              </Field>
              <FieldError of={action} name="button" />
              {extras.button !== "none" && (
                <Field label={t("Words on the button (empty: the usual ones)")}>
                  <input value={extras.button_label} maxLength={60} onChange={(e) => setExtra({ button_label: e.target.value })} {...action.box("button_label")} />
                </Field>
              )}
              {extras.button === "link" && (
                <>
                  <Field label={t("Web address")}>
                    <input type="url" value={extras.button_url} maxLength={300} placeholder="https://" onChange={(e) => setExtra({ button_url: e.target.value })} {...action.box("button_url")} />
                  </Field>
                  <FieldError of={action} name="button_url" />
                </>
              )}
            </details>
          )}
          <Problem text={action.error} />
          <div className="row">
            <button type="button" disabled={action.busy || !changed || !!wrong || !body.trim()} onClick={save}>
              {t("Save")}
            </button>
            <button type="button" className="quiet" disabled={action.busy || changed} title={changed ? t("Save first") : undefined} onClick={test}>
              <Send size={15} aria-hidden /> {t("Send a test to me")}
            </button>
            {template.changed && <Sure label={<><RotateCcw size={15} aria-hidden /> {t("Back to the standard wording")}</>} ask={t("Yes, use the standard wording")} onYes={standard} disabled={action.busy} />}
            {changed && (
              <button type="button" className="quiet" onClick={() => (setSubject(template.subject), setBody(template.body), setEnabled(template.enabled), setExtras(savedExtras))}>
                {t("Undo changes")}
              </button>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <div className="row between">
            <strong>{t("Preview")}</strong>
            {email && (
              <Segmented<"wide" | "phone">
                label={t("Width")}
                value={width}
                onChange={setWidth}
                options={[
                  ["wide", t("Computer")],
                  ["phone", t("Phone")],
                ]}
              />
            )}
          </div>
          <p className="soft mt-0!">{preview.order_number ? t("With your latest order, #{n}.", { n: preview.order_number }) : t("With made-up order details: your latest order is used once there is one.")}</p>
          {email && preview.html ? (
            <>
              <div className="soft">{t("Subject: {subject}", { subject: preview.subject })}</div>
              <iframe title={t("E-mail preview")} sandbox="" srcDoc={preview.html} className={cn("emails-frame", width === "phone" && "emails-frame-phone")} />
              <details className="mt-2">
                <summary className="soft cursor-pointer">{t("Plain-text version")}</summary>
                <pre className="support-full">{preview.text}</pre>
              </details>
            </>
          ) : (
            <div className="emails-sms">{preview.text}</div>
          )}
        </div>
      </div>
    </section>
  )
}

function Log({ onChanged }: { onChanged: () => void }) {
  const [status, setStatus] = useState<Status>("all")
  const [offset, setOffset] = useState(0)
  const [openedId, setOpenedId] = useState<string | null>(null)
  const query = new URLSearchParams({ status, limit: String(PAGE), offset: String(offset) })
  const { data, error, again } = useLoad(() => get<Schemas["MessageLog"]>(`/admin/messages/log?${query}`), [status, offset])
  // what is waiting goes out by itself: looked at again every 20 seconds
  useEffect(() => {
    const timer = setInterval(again, 20_000)
    return () => clearInterval(timer)
  }, [again])
  const c = data?.counts
  const pick = (key: Status) => (setStatus(key), setOffset(0))

  return (
    <>
      <StatTabs<Status>
        label={t("Messages by state")}
        value={status}
        onChange={pick}
        items={[
          { key: "waiting", label: t("Waiting"), count: c?.waiting ?? "…", hint: t("go out by themselves"), icon: Clock, tone: c?.waiting ? "warn" : "good" },
          { key: "sent", label: t("Sent"), count: c?.sent ?? "…", hint: t("the service took them"), icon: CheckCircle2, tone: "good" },
          { key: "not_connected", label: t("Not connected"), count: c?.not_connected ?? "…", hint: t("recorded, not sent"), icon: MessageSquare, tone: "plain" },
          { key: "failed", label: t("Failed"), count: c?.failed ?? "…", hint: t("gave up: try again"), icon: XCircle, tone: c?.failed ? "bad" : "good" },
          { key: "all", label: t("All"), count: c ? c.waiting + c.sent + c.not_connected + c.failed : "…", hint: t("every message"), icon: Mail, tone: "plain" },
        ]}
      />
      <Problem text={error} />
      {!data && !error && <Loading />}
      {data && data.rows.length === 0 && <Nothing icon={Mail} title={t("Nothing here yet")}>{t("Messages appear when orders come in and when you answer customers.")}</Nothing>}
      {!!data?.rows.length && (
        <div className="card table-card ui-reset enter">
          <div className="thead emails-log-grid" aria-hidden>
            <span>{t("To")}</span>
            <span>{t("Message")}</span>
            <span>{t("State")}</span>
            <span className="num">{t("When")}</span>
          </div>
          {data.rows.map((m) => (
            <button key={m.id} type="button" onClick={() => setOpenedId(m.id)} className="trow emails-log-grid w-full text-left">
              <span className="min-w-0">
                <Badge>{channel(m.channel)}</Badge>
                <span className="block truncate tabular-nums">{m.recipient === "owner" ? t("You (owner)") : m.recipient}</span>
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{m.subject || m.text}</span>
                <span className="block truncate text-[12px] text-(--tx3)">{known(m.template)}</span>
              </span>
              <span className="min-w-0">
                <Badge tone={SENT[m.status]?.tone ?? "plain"}>{sent(m.status)}</Badge>
                {m.status !== "sent" && m.last_error && m.status !== "not_connected" && <span className="block truncate text-[12px] text-(--bad)">{known(m.last_error)}</span>}
                {m.status === "waiting" && m.attempts > 0 && <span className="block text-[12px] text-(--tx3)">{t("Tried {n}×, next {when}", { n: m.attempts, when: when(m.run_at) })}</span>}
              </span>
              <span className="only-wide num text-(--tx3)">{when(m.sent_at ?? m.created_at)}</span>
            </button>
          ))}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
      {openedId && (
        <OneMessage
          id={openedId}
          onClose={() => setOpenedId(null)}
          onRetried={() => {
            again()
            onChanged()
          }}
        />
      )}
    </>
  )
}

function OneMessage({ id, onClose, onRetried }: { id: string; onClose: () => void; onRetried: () => void }) {
  const { data, error, again } = useLoad(() => get<Schemas["MessageOne"]>(`/admin/messages/log/${id}`), [id])
  const [width, setWidth] = useState<"wide" | "phone">("wide")
  const action = useAction()
  const m: Logged | undefined = data?.message
  const retry = () =>
    action.run(async () => {
      await post(`/admin/messages/log/${id}/retry`)
      toast(t("It will be tried again in a moment"))
      again()
      onRetried()
    })
  const to = (one: Logged) => (one.recipient === "owner" ? t("you") : one.recipient === "meta" ? "Meta" : one.recipient)
  return (
    <Drawer title={m ? t("{channel} to {who}", { channel: channel(m.channel), who: to(m) }) : t("Message")} sub={m ? `${known(m.template)} · ${when(m.created_at)}` : undefined} wide={!!data?.html} onClose={onClose}>
      <Problem text={error || action.error} />
      {!data && !error && <Loading rows={2} />}
      {m && (
        <>
          <div className="row">
            <Badge tone={SENT[m.status]?.tone ?? "plain"}>{sent(m.status)}</Badge>
            {m.sent_via && <span className="soft">{t("via {name}", { name: m.sent_via })}</span>}
            <span className="soft">{t.count(m.attempts, "{n} try", "{n} tries")}</span>
          </div>
          {m.last_error && <p className="problem">{known(m.last_error)}</p>}
          {(m.status === "failed" || m.status === "not_connected") && (
            <button type="button" disabled={action.busy} onClick={retry}>
              <RotateCcw size={15} aria-hidden /> {t("Try again")}
            </button>
          )}
          {m.subject && <p className="mb-1!">{t("Subject: {subject}", { subject: m.subject })}</p>}
          {data?.html ? (
            <>
              <Segmented<"wide" | "phone">
                label={t("Width")}
                value={width}
                onChange={setWidth}
                options={[
                  ["wide", t("Computer")],
                  ["phone", t("Phone")],
                ]}
              />
              <iframe title={t("The e-mail as sent")} sandbox="" srcDoc={data.html} className={cn("emails-frame", width === "phone" && "emails-frame-phone")} />
            </>
          ) : (
            <div className="emails-sms">{m.text}</div>
          )}
        </>
      )}
      <p className="soft mt-4! flex items-center gap-1">
        {width === "phone" ? <Smartphone size={14} aria-hidden /> : <Monitor size={14} aria-hidden />} {t("Messages are kept for the record.")}
      </p>
    </Drawer>
  )
}
