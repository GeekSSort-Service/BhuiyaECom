import { useEffect, useState } from "react"
import { get, type Schemas } from "../api"
import { LayoutDashboard, Plus } from "lucide-react"
import { Loading, PageHead } from "../components/ui/kit"
import { ShopDashboard } from "../components/ui/shop-dashboard"
import { Problem, useLoad } from "../ui"
import { Today } from "./Today"
import { when, words } from "../lang"

const t = words("dashboard")

const EVERY = 60_000

export function Dashboard({ name }: { name: string }) {
  const [days, setDays] = useState(30)
  const { data, error, again } = useLoad(() => get<Schemas["Dashboard"]>(`/admin/dashboard?days=${days}`), [days])

  // the figures stay current while the screen is open
  useEffect(() => {
    const timer = setInterval(again, EVERY)
    return () => clearInterval(timer)
  }, [again])

  return (
    <>
      <Problem text={error} />
      {error && (
        <button type="button" className="quiet" onClick={again}>
          {t("Try again")}
        </button>
      )}
      {data ? (
        <>
          <PageHead title={t("Dashboard")} icon={LayoutDashboard} sub={t("{name} · today is {day} in Dhaka", { name, day: when(`${data.today}T00:00:00Z`, { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" }) })}>
            <a href="#/expenses?add=1" className="button no-underline">
              <Plus size={16} aria-hidden /> {t("Add expense")}
            </a>
          </PageHead>
          <Today figures={data} onChange={again} />
          <ShopDashboard figures={data} days={days} onDays={setDays} />
        </>
      ) : (
        !error && <Loading />
      )}
    </>
  )
}
