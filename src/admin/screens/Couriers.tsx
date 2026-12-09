// Courier settings (spec/08 §2.6): for each courier the shop offers, is it working, on or off, and its store number.
// The keys themselves are set on the server, never here: this screen only says which are missing.

import { CircleCheck, CircleAlert, Copy, Power, RefreshCw, Truck } from "lucide-react"
import { useEffect, useRef, useState, type FormEvent } from "react"
import { get, ORDERS_CHANGED, post, type Schemas } from "../api"
import { Badge, Loading, PageHead, toast } from "../components/ui/kit"
import { courierStanding, type Standing } from "../logic/couriers"
import { copy } from "../logic/order"
import { digits, known, words } from "../lang"
import { Problem, Sure, useAction, useLoad } from "../ui"

const t = words("couriers")

type Account = Schemas["CourierAccount"]
type Check = Schemas["CourierCheck"]

/** What `courierStanding` says, in the screen's language: the same steps, each sentence whole. */
function standingText(account: Account, test: Check | null, standing: Standing): string {
  const name = account.label
  if (!account.connected) return t("Add {keys} on the server. Until then Book records a test parcel and calls nobody.", { keys: account.missing.join(", ") })
  if (!account.on) return t("No parcel can be booked with {name}. Parcels already booked are still followed.", { name })
  if (account.needs_store_id && !account.store_id) return t("Enter your store ID, then test the keys.")
  if (!test) return t("Press Test the keys to see that the courier accepts them.")
  if (!test.ok) {
    const message = test.message ?? ""
    return /reach|answer in time/i.test(message) ? t("Could not reach {name}. Try again in a minute.", { name }) : t("{name} did not accept the keys: {message}", { name, message: known(message) })
  }
  if (test.no_store_id || test.store_problem) return test.store_problem ? known(test.store_problem) : t("The keys work; enter your store ID.")
  if (standing.tone !== "good") return standing.text
  return test.balance ? t("Send parcels from the order desk. Balance {amount}.", { amount: `৳${digits(test.balance)}` }) : t("Send parcels from the order desk.")
}

export function Couriers() {
  const { data, error, again } = useLoad(() => get<Schemas["CourierSettings"]>("/admin/couriers"), [])
  // each connected courier's keys are tried once when the page opens, so the owner sees at once whether it works
  const [tests, setTests] = useState<Record<string, Check>>({})
  const tried = useRef(false)
  useEffect(() => {
    if (!data || tried.current) return
    tried.current = true
    for (const account of data.couriers.filter((c) => c.connected)) {
      post<Check>(`/admin/couriers/${account.courier}/check`).then(
        (result) => setTests((now) => ({ ...now, [account.courier]: result })),
        () => undefined,
      )
    }
  }, [data])
  const checking = useAction()
  const checkUpdates = () =>
    checking.run(async () => {
      const found = await post<Schemas["CourierSync"]>("/admin/couriers/sync")
      toast(found.changed ? t.count(found.changed, "{n} order updated", "{n} orders updated") : found.tried ? t("No courier changes") : t("No parcel to check"), found.failed > 0)
      window.dispatchEvent(new Event(ORDERS_CHANGED))
    })

  return (
    <>
      <PageHead title={t("Courier settings")} icon={Truck} sub={t("Is your courier working? Switch it on or off and give its store number. Keys are set on the server.")}>
        <button type="button" className="quiet" disabled={checking.busy} onClick={checkUpdates}>
          <RefreshCw size={15} aria-hidden /> {t("Check courier updates")}
        </button>
      </PageHead>
      <Problem text={error || checking.error} />
      {!data && !error && <Loading rows={2} />}
      {data && (
        <p className="tip mt-0!">
          <Truck size={16} className="flex-none text-(--acc)" aria-hidden />
          {t("Parcels on their way are checked with the courier every {n} minutes. The first courier is the one the order desk books.", { n: data.check_every_minutes })}
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        {data?.couriers.map((account) => (
          <Card key={`${account.courier}-${account.on}-${account.store_id}`} account={account} result={tests[account.courier] ?? null} onResult={(result) => setTests((now) => ({ ...now, [account.courier]: result }))} onSaved={again} />
        ))}
      </div>
    </>
  )
}

function Card({ account, result, onResult, onSaved }: { account: Account; result: Check | null; onResult: (result: Check) => void; onSaved: () => void }) {
  const [store, setStore] = useState(account.store_id_from === "saved" ? account.store_id : "")
  const test = useAction()
  const save = useAction()
  const standing = courierStanding(account, result)

  const runTest = () =>
    test.run(async () => {
      onResult(await post<Check>(`/admin/couriers/${account.courier}/check`))
    })
  const send = (on: boolean, storeId: string) =>
    save.run(async () => {
      await post<Schemas["CourierSettings"]>(`/admin/couriers/${account.courier}`, { on, store_id: storeId } satisfies Schemas["CourierChange"])
      toast(t("{courier} saved", { courier: account.label }))
      onSaved()
    })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    void send(account.on, store.trim())
  }

  return (
    <section className="card grid gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <h2 className="m-0! mr-auto">{account.label}</h2>
        {account.default && <Badge>{t("Default")}</Badge>}
        {account.sandbox && <Badge tone="warn">{t("Test system")}</Badge>}
        <Badge tone={account.on ? "good" : "plain"}>{account.on ? t("On") : t("Off")}</Badge>
      </header>

      <div role="status" className="flex gap-3 rounded-[12px] bg-(--hv) p-3">
        {standing.tone === "good" ? <CircleCheck size={22} className="flex-none text-(--good)" aria-hidden /> : <CircleAlert size={22} className={standing.tone === "bad" ? "flex-none text-(--bad)" : "flex-none text-(--warn)"} aria-hidden />}
        <span>
          <strong className="block">{t(standing.title)}</strong>
          <span className="block text-[13.5px] text-(--tx2)">{standingText(account, result, standing)}</span>
        </span>
      </div>
      {result?.stores && result.stores.length > 0 && (result.no_store_id || result.store_problem) && (
        <p className="soft m-0! text-[13px]!">{t("Your stores: {stores}", { stores: result.stores.map((s) => `${s.name} = ${s.id}`).join(", ") })}</p>
      )}

      {account.updates && <Updates updates={account.updates} />}

      <form className="grid gap-2" onSubmit={submit}>
        {account.needs_store_id && (
          <label className="field">
            <span>
              {t("Store ID")}{" "}
              <span className="text-(--tx3)">
                ({account.store_id_from === "saved" ? t("saved here") : account.store_id_from === "server" ? t("from the server: {id}", { id: account.store_id }) : t("needed")})
              </span>
            </span>
            <input value={store} maxLength={40} onChange={(e) => setStore(e.target.value)} placeholder={account.store_id_from === "server" ? account.store_id : t("Your store number at the courier")} />
          </label>
        )}
        <Problem text={save.error || test.error} />
        <div className="flex flex-wrap gap-2">
          {account.needs_store_id && (
            <button type="submit" disabled={save.busy}>
              {t("Save")}
            </button>
          )}
          {account.connected && (
            <button type="button" className="quiet" disabled={test.busy} onClick={runTest}>
              <RefreshCw size={15} aria-hidden /> {t("Test the keys")}
            </button>
          )}
          {account.on ? (
            <Sure label={<><Power size={15} aria-hidden /> {t("Switch off")}</>} ask={t("Tap again: no parcel can be booked")} disabled={save.busy} onYes={() => send(false, account.store_id_from === "saved" ? account.store_id : "")} />
          ) : (
            <button type="button" className="quiet" disabled={save.busy} onClick={() => send(true, account.store_id_from === "saved" ? account.store_id : "")}>
              <Power size={15} aria-hidden /> {t("Switch on")}
            </button>
          )}
        </div>
      </form>
    </section>
  )
}

/** For a courier that tells the shop of each change itself: the address to paste in the courier's own settings. */
function Updates({ updates }: { updates: Schemas["CourierUpdates"] }) {
  return (
    <div className="grid gap-1.5 rounded-[12px] border border-(--bd) p-3">
      <div className="flex flex-wrap items-center gap-2">
        <strong className="mr-auto text-[14px]">{t("Your status-update address")}</strong>
        <Badge tone={updates.ready ? "good" : "warn"}>{updates.ready ? t("Connected") : t("Not connected")}</Badge>
      </div>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-[8px] bg-(--hv) px-2 py-1.5 text-[13px]">{updates.address}</code>
        <button type="button" className="quiet" onClick={async () => toast((await copy(updates.address)) ? t("Address copied") : t("Could not copy"), false)}>
          <Copy size={15} aria-hidden /> {t("Copy")}
        </button>
      </div>
      <span className="soft text-[13px]!">
        {updates.ready ? t("Paste it in the courier's settings: each parcel then moves here as soon as the courier knows.") : t("Not connected: add {keys} on the server, then paste this address in the courier's settings.", { keys: updates.missing.join(", ") })}
      </span>
    </div>
  )
}
