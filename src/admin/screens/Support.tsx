// Messages from the website's contact form (spec/08 §2.23). A reply is promised within 72 hours. Replies are saved
// and queued; they go out by SMS or e-mail once a provider is connected.

import { AlarmClock, CheckCircle2, Inbox, LifeBuoy, Mail, MessageCircle, Phone, RotateCcw } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"
import { get, post, type Schemas } from "../api"
import { Badge, Drawer, Loading, Nothing, PageHead, Pager, Search, StatTabs, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { when as at, words as wordsOf } from "../lang"
import { dueText, orderLink, orderParts, smsParts, TOPICS } from "../logic/support"
import { Field, Problem, useAction, useLoad } from "../ui"

const PAGE = 20
type Ticket = Schemas["SupportTicket"]
type Tab = "open" | "overdue" | "resolved" | "all"

const t = wordsOf("support")

const when = (time: string) => at(time, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })

const HOUR = 3_600_000

/** `dueText` (support.ts), said in the screen's language: the same rule, the same colour. */
function dueSaid(ticket: Ticket): ReturnType<typeof dueText> {
  const due = dueText(ticket)
  if (ticket.status === "resolved") return { ...due, text: ticket.resolved_at ? t("Resolved {day}", { day: at(ticket.resolved_at, { day: "numeric", month: "short" }) }) : t("Resolved") }
  const left = new Date(ticket.due_at).getTime() - Date.now()
  if (left < 0) return { ...due, text: t("{n}h overdue", { n: Math.max(1, Math.floor(-left / HOUR)) }) }
  const hours = Math.floor(left / HOUR)
  return { ...due, text: hours < 1 ? t("Reply due within the hour") : t("Reply due in {n}h", { n: hours }) }
}

/** The topic's name, in the screen's language. */
const topicSaid = (topic: string) => t(TOPICS[topic] ?? topic)

/** The tab an address like `#/support?tab=overdue` asks for; else Open. */
export const supportTab = (asked: string | null): Tab => (asked === "overdue" || asked === "resolved" || asked === "all" ? asked : "open")

export function Support({ start = "open" }: { start?: Tab }) {
  const [tab, setTab] = useState<Tab>(start)
  const [words, setWords] = useState("")
  const [offset, setOffset] = useState(0)
  const [openedId, setOpenedId] = useState<string | null>(null)
  const query = new URLSearchParams({ status: tab, limit: String(PAGE), offset: String(offset) })
  if (words) query.set("q", words)
  const { data, error, again } = useLoad(() => get<Schemas["SupportTickets"]>(`/admin/support-tickets?${query}`), [tab, words, offset])
  // new messages and the clock: looked at again every minute
  useEffect(() => {
    const timer = setInterval(again, 60_000)
    return () => clearInterval(timer)
  }, [again])
  const opened = data?.tickets.find((t) => t.id === openedId) ?? null
  const counts = data?.counts

  return (
    <>
      <PageHead title={t("Support")} icon={LifeBuoy} sub={t("Messages from the website's Contact page. Customers are promised a reply within 72 hours.")} />
      <StatTabs<Tab>
        label={t("Messages by state")}
        value={tab}
        onChange={(key) => (setTab(key), setOffset(0))}
        items={[
          { key: "open", label: t("Open"), count: counts?.open ?? "…", hint: t("waiting for a reply"), icon: MessageCircle, tone: counts?.open ? "warn" : "good" },
          { key: "overdue", label: t("Overdue"), count: counts?.overdue ?? "…", hint: t("past the promised time"), icon: AlarmClock, tone: counts?.overdue ? "bad" : "good" },
          { key: "resolved", label: t("Resolved"), count: counts?.resolved ?? "…", hint: t("answered and closed"), icon: CheckCircle2, tone: "good" },
          { key: "all", label: t("All"), count: counts?.all ?? "…", hint: t("every message"), icon: Inbox, tone: "plain" },
        ]}
      />
      <div className="row">
        <Search label={t("Ticket, name, phone or order")} onSearch={(value) => (setWords(value), setOffset(0))} />
      </div>
      <Problem text={error} />
      {!data && !error && <Loading />}
      {data && data.tickets.length === 0 && <Nothing icon={LifeBuoy} title={words ? t("No message matches") : tab === "resolved" ? t("Nothing resolved yet") : t("No messages need a reply")} />}
      {!!data?.tickets.length && (
        <div className="card table-card ui-reset enter">
          <div className="thead support-grid" aria-hidden>
            <span>{t("Ticket")}</span>
            <span>{t("From")}</span>
            <span>{t("Message")}</span>
            <span>{t("Reply")}</span>
            <span className="num">{t("Received")}</span>
          </div>
          {data.tickets.map((ticket) => {
            const due = dueSaid(ticket)
            return (
              <button key={ticket.id} type="button" data-ticket={ticket.number} onClick={() => setOpenedId(ticket.id)} className="trow support-grid w-full text-left">
                <span className="min-w-0">
                  <strong className="block tabular-nums">{ticket.number}</strong>
                  <Badge>{topicSaid(ticket.topic)}</Badge>
                </span>
                <span className="only-wide min-w-0">
                  <span className="block truncate font-medium">{ticket.name}</span>
                  <span className="block truncate text-[12.5px] text-(--tx3) tabular-nums">
                    {ticket.phone}
                    {ticket.order_number && ` · ${t("order #{number}", { number: String(ticket.order_number) })}`}
                  </span>
                </span>
                <span className="min-w-0">
                  <span className="only-narrow block truncate font-medium">
                    {ticket.name} · {ticket.phone}
                  </span>
                  <span className="support-message">{ticket.message}</span>
                  {ticket.replies.length > 0 && (
                    <span className="block text-[12px] text-(--tx3)">
                      {t.count(ticket.replies.length, "{n} reply saved", "{n} replies saved")}
                    </span>
                  )}
                </span>
                <span>
                  <Badge tone={due.tone}>{due.text}</Badge>
                </span>
                <span className="only-wide num text-(--tx3)">{when(ticket.created_at)}</span>
              </button>
            )
          })}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
      {opened && <OneTicket key={opened.id} ticket={opened} onClose={() => setOpenedId(null)} onSaved={again} />}
    </>
  )
}

function OneTicket({ ticket, onClose, onSaved }: { ticket: Ticket; onClose: () => void; onSaved: () => void }) {
  const [note, setNote] = useState(ticket.staff_note ?? "")
  const [reply, setReply] = useState("")
  const [channel, setChannel] = useState<"sms" | "email">("sms")
  const [resolve, setResolve] = useState(true)
  // one press of Send: a retry after a lost answer sends the same key, so the reply is not saved twice
  const [key, setKey] = useState(newKey)
  const action = useAction()
  const due = dueSaid(ticket)
  const open = ticket.status === "open"

  const change = (body: { status?: string; staff_note?: string }, done: string) =>
    action.run(async () => {
      await post(`/admin/support-tickets/${ticket.id}`, body)
      toast(done)
      onSaved()
    })

  const send = (event: FormEvent) => {
    event.preventDefault()
    action.run(async () => {
      await post(`/admin/support-tickets/${ticket.id}/reply`, { message: reply.trim(), channel, resolve: open && resolve, key })
      toast(t("Reply saved. It goes out in a moment (see E-mails for the send log)."))
      setReply("")
      setKey(newKey())
      onSaved()
    })
  }

  return (
    <Drawer title={`${ticket.number} · ${topicSaid(ticket.topic)}`} sub={t("From {name}, {time}", { name: ticket.name, time: when(ticket.created_at) })} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={due.tone}>{due.text}</Badge>
        {ticket.order_number && /\d/.test(ticket.order_number) && (
          <a className="button quiet" href={orderLink(ticket.order_number)}>
            {t("Open order #{number}", { number: ticket.order_number.replace(/\D/g, "") })}
          </a>
        )}
      </div>
      <div className="row">
        <a className="button quiet" href={`tel:${ticket.phone}`}>
          <Phone size={15} aria-hidden /> {ticket.phone}
        </a>
        {ticket.email && (
          <a className="button quiet" href={`mailto:${ticket.email}?subject=${encodeURIComponent(`Re: ${ticket.number}`)}`}>
            <Mail size={15} aria-hidden /> {ticket.email}
          </a>
        )}
      </div>
      <p className="support-full">
        {orderParts(ticket.message).map((part, i) =>
          typeof part === "string" ? (
            part
          ) : (
            <a key={i} href={orderLink(part.number)}>
              {part.said}
            </a>
          ),
        )}
      </p>

      {ticket.replies.length > 0 && (
        <>
          <h2 className="mt-4!">{t("Replies")}</h2>
          {ticket.replies.map((r, i) => (
            <div key={i} className="border-b border-(--bd) py-2">
              <div className="soft">
                {r.by} · {r.channel === "sms" ? t("by SMS") : t("by e-mail")} · {when(r.created_at)}
              </div>
              <div className="whitespace-pre-wrap">{r.message}</div>
            </div>
          ))}
        </>
      )}

      <form onSubmit={send} className="mt-4">
        <Field label={t("Reply to the customer")}>
          <textarea rows={4} maxLength={1000} value={reply} onChange={(e) => setReply(e.target.value)} />
        </Field>
        <div className="row between">
          <span className="soft tabular-nums">
            {t("{n} / 1000", { n: reply.trim().length })}{channel === "sms" && reply.trim() && ` · ${t("{n} SMS", { n: smsParts(reply.trim()) })}`}
          </span>
          <select aria-label={t("Send by")} value={channel} onChange={(e) => setChannel(e.target.value as "sms" | "email")} className="w-auto!">
            <option value="sms">{t("By SMS")}</option>
            {ticket.email && <option value="email">{t("By e-mail")}</option>}
          </select>
        </div>
        {open && (
          <label className="row">
            <input type="checkbox" className="w-auto!" checked={resolve} onChange={(e) => setResolve(e.target.checked)} /> {t("Mark it resolved")}
          </label>
        )}
        <p className="soft">{t("Replies are kept and sent by the shop's queue. If SMS or e-mail is not connected, E-mails shows it.")}</p>
        <button type="submit" disabled={action.busy || !reply.trim()}>
          {t("Save reply")}
        </button>
      </form>

      <h2 className="mt-5!">{t("Staff note")}</h2>
      <Field label={t("What was done (only staff see this)")}>
        <textarea rows={3} maxLength={3000} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Problem text={action.error} />
      <div className="row">
        {open ? (
          <button type="button" disabled={action.busy} onClick={() => change({ staff_note: note.trim(), status: "resolved" }, t("Resolved"))}>
            <CheckCircle2 size={15} aria-hidden /> {t("Save and resolve")}
          </button>
        ) : (
          <button type="button" className="quiet" disabled={action.busy} onClick={() => change({ status: "open" }, t("Opened again"))}>
            <RotateCcw size={15} aria-hidden /> {t("Reopen")}
          </button>
        )}
        <button type="button" className="quiet" disabled={action.busy || note.trim() === (ticket.staff_note ?? "")} onClick={() => change({ staff_note: note.trim() }, t("Note saved"))}>
          {t("Save note")}
        </button>
      </div>
    </Drawer>
  )
}
