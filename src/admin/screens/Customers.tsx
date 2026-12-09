// Everyone who has ordered, one per mobile number, with their orders in a side panel. Read only.

import { Mail, Phone, Users } from "lucide-react"
import { useState } from "react"
import { get, type Schemas } from "../api"
import { Badge, Drawer, Loading, Nothing, PageHead, Pager, Search } from "../components/ui/kit"
import { takaShown } from "../logic/money"
import { Problem, useLoad } from "../ui"
import { statusWords } from "../logic/order"
import { locale, num, words as wordsOf } from "../lang"

const t = wordsOf("customers")

const PAGE = 50
type Customer = Schemas["Customer"]

const day = (at: string) => new Date(at).toLocaleDateString(locale(), { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" })

export function Customers() {
  const [words, setWords] = useState("")
  const [offset, setOffset] = useState(0)
  const [opened, setOpened] = useState<Customer | null>(null)
  const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
  if (words) query.set("q", words)
  const { data, error } = useLoad(() => get<Schemas["CustomerList"]>(`/admin/customers?${query}`), [words, offset])

  return (
    <>
      <PageHead title={t("Customers")} icon={Users} sub={data ? t.count(data.count, "{n} mobile number has ordered", "{n} mobile numbers have ordered") : t("Everyone who has ordered")} />
      <div className="row">
        <Search label={t("Name or mobile number")} onSearch={(value) => (setWords(value), setOffset(0))} />
      </div>
      <Problem text={error} />
      {!data && !error && <Loading />}
      {data && data.items.length === 0 && <Nothing icon={Users} title={words ? t("No customer matches") : t("No orders yet")} />}
      {!!data?.items.length && (
        <div className="card table-card ui-reset enter">
          <div className="thead customers-grid" aria-hidden>
            <span>{t("Customer")}</span>
            <span>{t("Mobile")}</span>
            <span>{t("District")}</span>
            <span className="num">{t("Orders")}</span>
            <span className="num">{t("Spent")}</span>
            <span className="num">{t("Average order")}</span>
            <span className="num">{t("Last order")}</span>
          </div>
          {data.items.map((person) => (
            <button key={person.phone} type="button" data-customer={person.phone} onClick={() => setOpened(person)} className="trow customers-grid w-full text-left">
              <span className="flex min-w-0 items-center gap-3">
                <span className="grid h-9 w-9 flex-none place-items-center rounded-full bg-(--acc2) font-semibold text-(--acc)">{person.name.slice(0, 1).toUpperCase()}</span>
                <span className="min-w-0">
                  <span className="block truncate font-semibold">{person.name}</span>
                  {person.email && <span className="only-wide block truncate text-[12.5px] text-(--tx3)">{person.email}</span>}
                  <span className="only-narrow block truncate text-[13px] text-(--tx3)">
                    {person.phone} · {person.district} · {t("last {day}", { day: day(person.last_at) })}
                  </span>
                </span>
              </span>
              <span className="only-wide tabular-nums">{person.phone}</span>
              <span className="only-wide truncate text-(--tx2)">{person.district}</span>
              <span className="only-wide num">{num(person.orders)}</span>
              <span className="num">
                <strong className="block">{takaShown(person.sales_paisa)}</strong>
                <span className="only-narrow text-[12px] text-(--tx3)">
                  {t.count(person.orders, "{n} order", "{n} orders")}
                </span>
              </span>
              <span className="only-wide num text-(--tx2)">{takaShown(Math.round(person.sales_paisa / Math.max(person.orders, 1) / 100) * 100)}</span>
              <span className="only-wide num text-(--tx3)">{day(person.last_at)}</span>
            </button>
          ))}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
      {opened && <Theirs key={opened.phone} person={opened} onClose={() => setOpened(null)} />}
    </>
  )
}

function Theirs({ person, onClose }: { person: Customer; onClose: () => void }) {
  const { data, error } = useLoad(() => get<Schemas["OrderList"]>(`/admin/orders?q=${encodeURIComponent(person.phone)}&limit=100`), [person.phone])
  return (
    <Drawer title={person.name} sub={`${person.phone} · ${t("customer since {day}", { day: day(person.first_at) })}`} onClose={onClose}>
      <div className="grid gap-2 sm:grid-cols-2">
        <a className="button" href={`tel:${person.phone}`}>
          <Phone size={16} aria-hidden /> {t("Call {phone}", { phone: person.phone })}
        </a>
        {person.email && (
          <a className="button quiet min-w-0" href={`mailto:${person.email}`}>
            <Mail size={16} aria-hidden /> <span className="truncate">{person.email}</span>
          </a>
        )}
      </div>
      <h2 className="mt-5!">{t("Orders")}</h2>
      <Problem text={error} />
      {!data && !error && <Loading rows={2} />}
      {data?.orders.map((order) => (
        <div key={order.id} className="border-b border-(--bd) py-3">
          <div className="flex items-center justify-between gap-2">
            <a href={`#/orders/${order.id}`} className="font-semibold">
              #{order.number}
            </a>
            <Badge tone={order.status === "pending" ? "warn" : order.status === "confirmed" ? "good" : order.status === "cancelled" ? "bad" : "plain"}>{statusWords(order.status)}</Badge>
            <strong className="tabular-nums">{takaShown(order.total_paisa)}</strong>
          </div>
          <div className="soft">
            {day(order.created_at)} · {order.items.map((item) => `${num(item.quantity)} × ${item.title}`).join(", ")}
          </div>
        </div>
      ))}
    </Drawer>
  )
}
