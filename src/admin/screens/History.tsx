// Who changed what, newest first, grouped by the Dhaka day (spec/08 §2.11). Read only.

import { Banknote, Boxes, ClipboardList, History as Clock, SlidersHorizontal, Users, type LucideIcon } from "lucide-react"
import { useState } from "react"
import { get, type Schemas } from "../api"
import { Loading, Nothing, PageHead, Pager, Search, Segmented } from "../components/ui/kit"
import { Problem, useLoad } from "../ui"
import { known, locale, words as wordsOf } from "../lang"

const t = wordsOf("history")

const PAGE = 50
const AREAS = [
  ["", "Everything"],
  ["sales", "Sales"],
  ["stock", "Products and stock"],
  ["buying", "Expenses"],
  ["customers", "Reviews and support"],
  ["settings", "Settings and staff"],
] as const
/** Each area as the list names it. */
const AREA_NAMES: Record<string, string> = { sales: "sales", stock: "stock", buying: "buying", customers: "customers", settings: "settings" }
const ICONS: Record<string, LucideIcon> = { sales: ClipboardList, stock: Boxes, buying: Banknote, customers: Users, settings: SlidersHorizontal }

const dayOf = (at: string) => new Date(at).toLocaleDateString(locale(), { timeZone: "Asia/Dhaka", weekday: "long", day: "numeric", month: "long", year: "numeric" })
const timeOf = (at: string) => new Date(at).toLocaleTimeString(locale(), { timeZone: "Asia/Dhaka", hour: "2-digit", minute: "2-digit" })

export function History() {
  const [area, setArea] = useState<(typeof AREAS)[number][0]>("")
  const [words, setWords] = useState("")
  const [staff, setStaff] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [offset, setOffset] = useState(0)

  const query = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })
  for (const [name, value] of Object.entries({ area, q: words, staff, from, to })) if (value) query.set(name, value)
  const { data, error } = useLoad(() => get<Schemas["History"]>(`/admin/history?${query}`), [area, words, staff, from, to, offset])

  /** Every filter change starts from the first page. */
  const narrow =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setOffset(0)
    }

  const days = new Map<string, Schemas["HistoryLine"][]>()
  for (const line of data?.items ?? []) days.set(dayOf(line.created_at), [...(days.get(dayOf(line.created_at)) ?? []), line])

  return (
    <>
      <PageHead title={t("History")} icon={Clock} sub={t("Who changed what, and when. This list cannot be edited.")} />
      <Segmented label={t("Which kind of change")} value={area} onChange={narrow(setArea)} options={AREAS.map(([key, label]) => [key, t(label)] as const)} />
      <div className="row">
        <Search label={t("Search a product or a change")} onSearch={narrow(setWords)} />
      </div>
      <div className="fields mb-2">
        <label className="field mb-0!">
          <span>{t("Who")}</span>
          <select value={staff} onChange={(e) => narrow(setStaff)(e.target.value)}>
            <option value="">{t("Anyone")}</option>
            {data?.people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field mb-0!">
          <span>{t("From")}</span>
          <input type="date" value={from} onChange={(e) => narrow(setFrom)(e.target.value)} />
        </label>
        <label className="field mb-0!">
          <span>{t("To")}</span>
          <input type="date" value={to} onChange={(e) => narrow(setTo)(e.target.value)} />
        </label>
      </div>

      <Problem text={error} />
      {!data && !error && <Loading />}
      {data && data.items.length === 0 && <Nothing icon={Clock} title={t("No changes here")} />}
      {data && data.items.length > 0 && (
        <div className="card table-card enter">
          <div className="thead history-grid" aria-hidden>
            <span className="num">{t("Time")}</span>
            <span>{t("What changed")}</span>
            <span>{t("Details")}</span>
            <span>{t("Area")}</span>
            <span>{t("By")}</span>
          </div>
          {[...days].map(([day, lines]) => (
            <section key={day}>
              <h2 className="table-day">{day}</h2>
              {lines.map((line) => {
                const Icon = ICONS[line.area] ?? Clock
                return (
                  <div key={line.id} data-line={line.kind} className="trow history-grid items-start!">
                    <time className="num text-(--tx3) max-lg:order-last">{timeOf(line.created_at)}</time>
                    <span className="flex min-w-0 items-start gap-2.5">
                      <span className="grid h-8 w-8 flex-none place-items-center rounded-[10px] bg-(--acc2) text-(--acc)">
                        <Icon size={16} aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <strong className="block text-[14px]">{known(line.title)}</strong>
                        <span className="only-narrow block text-[13px] text-(--tx2)">{line.detail}</span>
                        <span className="only-narrow block text-[12px] text-(--tx3)">{line.by ?? t("The system")}</span>
                      </span>
                    </span>
                    <span className="only-wide text-(--tx2)">{line.detail ?? "—"}</span>
                    <span className="only-wide text-(--tx3) capitalize">{t(AREA_NAMES[line.area] ?? line.area)}</span>
                    <span className="only-wide truncate text-(--tx2)">{line.by ?? t("The system")}</span>
                  </div>
                )
              })}
            </section>
          ))}
        </div>
      )}
      {data && <Pager offset={offset} limit={PAGE} count={data.count} onOffset={setOffset} />}
    </>
  )
}
