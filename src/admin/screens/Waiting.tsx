// Who is waiting for a sold-out product: asked on the website, or typed in here for someone who asked on Messenger.

import { ArrowLeft, Clock, MessageCircle, Phone, Plus, X } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, post, remove, type Schemas } from "../api"
import { Badge, Loading, Nothing, PageHead, Search, toast } from "../components/ui/kit"
import { words } from "../lang"
import { ago } from "../logic/order"
import { Field, FieldError, Problem, Sure, useAction, useLoad } from "../ui"

const t = words("stock")

const named = (title: string, variant: string | null | undefined) => (variant && variant !== "Default" ? `${title} · ${variant}` : title)

export function Waiting() {
  const list = useLoad(() => get<Schemas["StockWaits"]>("/admin/stock-waits"), [])
  const [search, setSearch] = useState("")
  // only what is sold out can be waited for
  const found = useLoad(
    async () => (search ? (await get<Schemas["CounterItems"]>(`/admin/counter/items?q=${encodeURIComponent(search)}`)).items.filter((item) => item.available === 0) : []),
    [search],
  )
  const [item, setItem] = useState<Schemas["CounterItem"] | null>(null)
  const [phone, setPhone] = useState("")
  const action = useAction(["phone"])
  const removing = useAction()

  const add = (event: FormEvent) => {
    event.preventDefault()
    if (!item || !phone.trim() || action.busy) return
    void action.run(async () => {
      await post<Schemas["StockWaits"]>("/admin/stock-waits", { variant_id: item.variant_id, phone: phone.trim() } satisfies Schemas["StockWaitNew"])
      toast(t("Number added"))
      setPhone("")
      list.again()
    })
  }
  const takeOff = (id: string) =>
    removing.run(async () => {
      await remove<Schemas["StockWaits"]>(`/admin/stock-waits/${id}`)
      list.again()
    })

  return (
    <>
      <PageHead title={t("Waiting for stock")} icon={Clock} sub={t("Customers who want to be told when a sold-out product is back.")}>
        <a className="button quiet" href="#/stock">
          <ArrowLeft size={16} aria-hidden /> {t("Inventory")}
        </a>
      </PageHead>
      {list.data && (
        <p className="tip">
          <MessageCircle size={16} className="flex-none text-(--acc)" aria-hidden />
          <span>{list.data.automatic ? t("When a product is back, each number gets one SMS by itself and leaves this list.") : t("SMS is not sending by itself. When a product is back, ring or WhatsApp these numbers, then take them off.")}</span>
        </p>
      )}

      <div className="card">
        <strong>{t("Add someone who asked you")}</strong>
        {item ? (
          <form className="mt-2 flex flex-wrap items-end gap-3" onSubmit={add}>
            <span className="min-h-[44px] content-center">
              <strong>{named(item.title, item.variant_title)}</strong>{" "}
              <button type="button" className="link" onClick={() => setItem(null)}>
                {t("Change")}
              </button>
            </span>
            <Field label={t("Mobile number")}>
              <input type="tel" inputMode="tel" maxLength={20} autoFocus autoComplete="off" value={phone} onChange={(e) => setPhone(e.target.value)} {...action.box("phone")} />
              <FieldError of={action} name="phone" />
            </Field>
            <button type="submit" disabled={!phone.trim() || action.busy}>
              <Plus size={16} aria-hidden /> {t("Add")}
            </button>
          </form>
        ) : (
          <div className="mt-2">
            <Search label={t("Which sold-out product do they want?")} onSearch={setSearch} />
            <div className="mt-2 flex flex-wrap gap-2">
              {found.data?.map((one) => (
                <button key={one.variant_id} type="button" className="chip" onClick={() => setItem(one)}>
                  {named(one.title, one.variant_title)}
                </button>
              ))}
            </div>
            {search && found.data?.length === 0 && <p className="soft">{t("No sold-out product by that name.")}</p>}
          </div>
        )}
        <Problem text={action.error} />
      </div>

      <Problem text={list.error || removing.error} />
      {!list.data && !list.error && <Loading />}
      {list.data?.waits.length === 0 && <Nothing icon={Clock} title={t("Nobody is waiting")} />}
      {!!list.data?.waits.length && (
        <div className="card p-0!">
          {list.data.waits.map((wait) => {
            const back = wait.available == null || wait.available > 0
            return (
              <div key={wait.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-(--bd) px-4 py-3 last:border-0">
                <span className="min-w-[200px] flex-1">
                  <strong className="block">{named(wait.product_title, wait.variant_title)}</strong>
                  <span className="soft">
                    {wait.typed_in ? t("Typed in") : t("Asked on the website")} · {ago(wait.asked_at)}
                  </span>
                </span>
                <Badge tone={back ? "good" : "plain"}>{back ? t("Back in stock") : t("Sold out")}</Badge>
                <a href={`tel:${wait.phone}`} className="inline-flex items-center gap-1.5">
                  <Phone size={14} aria-hidden /> {wait.phone}
                </a>
                {/* 88 is Bangladesh's country code: the stored number starts with 01 */}
                <a className="button quiet" href={`https://wa.me/88${wait.phone}`} target="_blank" rel="noreferrer">
                  <MessageCircle size={15} aria-hidden /> WhatsApp
                </a>
                <Sure label={<X size={15} aria-hidden />} name={t("Take {phone} off the list", { phone: wait.phone })} ask={t("Tap again to remove")} disabled={removing.busy} onYes={() => takeOff(wait.id)} />
              </div>
            )
          })}
        </div>
      )}
    </>
  )
}
