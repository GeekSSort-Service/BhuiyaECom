// A new order taken on Messenger, WhatsApp or the phone: tap the products, type who it goes to, Save. It then joins
// the same confirm and courier steps as a website order.

import { ArrowLeft, Check, Minus, Plus, ShoppingBag, X } from "lucide-react"
import { useState, type FormEvent } from "react"
import { get, ORDERS_CHANGED, post, type Schemas } from "../api"
import { Loading, PageHead, Search, Segmented, toast } from "../components/ui/kit"
import { newKey } from "../logic/key"
import { words } from "../lang"
import { takaShown } from "../logic/money"
import { addItem, blank, itemsTotal, orderBody, setQuantity, stillNeeded, type Form } from "../logic/typedOrder"
import { Field, Problem, useAction, useLoad } from "../ui"

const t = words("orders")

const named = (item: Schemas["CounterItem"]) => (item.variant_title ? `${item.title} · ${item.variant_title}` : item.title)

export function NewOrder() {
  const [form, setForm] = useState(blank)
  // one key for this order: pressing Save again, or after a lost reply, saves it once
  const [request] = useState(newKey)
  const [search, setSearch] = useState("")
  const path = search ? `/admin/counter/items?q=${encodeURIComponent(search)}` : "/admin/counter/items?offset=0&limit=12"
  const found = useLoad(() => get<Schemas["CounterItems"]>(path), [path])
  const action = useAction()
  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm((now) => ({ ...now, [key]: value }))
  const needed = stillNeeded(form)

  const save = (event: FormEvent) => {
    event.preventDefault()
    if (needed || action.busy) return
    void action.run(async () => {
      const made = await post<Schemas["TypedOrderMade"]>("/admin/orders", orderBody(form, request))
      const number = String(made.number)
      toast(made.created ? t("Order #{number} saved", { number }) : t("Order #{number} was already saved", { number }))
      window.dispatchEvent(new Event(ORDERS_CHANGED))
      location.hash = `#/orders/${made.id}`
    })
  }

  return (
    <>
      <PageHead title={t("New order")} inner sub={t("An order taken on Messenger, WhatsApp or the phone.")}>
        <a className="button quiet" href="#/orders">
          <ArrowLeft size={16} aria-hidden /> {t("Orders")}
        </a>
      </PageHead>
      <div className="mt-3 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="product-main">
          {form.lines.length > 0 && (
            <ul className="card m-0! mb-2! list-none" aria-label={t("In this order")}>
              {form.lines.map(({ item, quantity }) => {
                const name = named(item)
                const to = (n: number) => set("lines", setQuantity(form.lines, item.variant_id, n))
                return (
                  <li key={item.variant_id} className="flex flex-wrap items-center gap-2 border-b border-(--bd) py-2 last:border-0">
                    <span className="mr-auto min-w-0">
                      <strong className="block">{name}</strong>
                      <span className="soft">{takaShown(item.price_paisa)}</span>
                    </span>
                    <button type="button" className="quiet" aria-label={t("One less of {name}", { name })} onClick={() => to(quantity - 1)}>
                      <Minus size={15} aria-hidden />
                    </button>
                    <input className="w-16! text-center" inputMode="numeric" aria-label={t("How many of {name}", { name })} value={quantity} onChange={(e) => to(Number(e.target.value.replace(/\D/g, "")) || 1)} />
                    <button type="button" className="quiet" aria-label={t("One more of {name}", { name })} onClick={() => to(quantity + 1)}>
                      <Plus size={15} aria-hidden />
                    </button>
                    <strong className="w-24 text-right">{takaShown(item.price_paisa * quantity)}</strong>
                    <button type="button" className="quiet" aria-label={t("Remove {name}", { name })} onClick={() => to(0)}>
                      <X size={15} aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          <Search label={t("Find a product by name or code")} onSearch={setSearch} focus />
          <Problem text={found.error} />
          {!found.data && !found.error && <Loading />}
          {found.data && !found.data.items.length && <p className="soft">{t("No product found.")}</p>}
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
            {found.data?.items.map((item) => (
              <button key={item.variant_id} type="button" className="quiet flex! items-center justify-start! gap-3 text-left" disabled={item.available === 0} onClick={() => setForm((now) => ({ ...now, lines: addItem(now.lines, item) }))}>
                <span className="grid h-12 w-12 flex-none place-items-center overflow-hidden rounded-[8px] bg-(--hv)">{item.thumbnail ? <img className="h-full w-full object-cover" src={item.thumbnail} alt="" loading="lazy" /> : <ShoppingBag size={20} aria-hidden />}</span>
                <span className="min-w-0">
                  <strong className="block">{named(item)}</strong>
                  <span className="soft">
                    {takaShown(item.price_paisa)}
                    {item.available === 0 ? ` · ${t("Sold out")}` : item.available == null ? "" : ` · ${t("{n} left", { n: item.available })}`}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {found.data && (found.data.more || (found.data.count ?? 0) > found.data.items.length) && <p className="soft">{t("Type a name to find other products.")}</p>}
        </div>

        <form className="product-side" onSubmit={save}>
          <Segmented
            label={t("Where the order came from")}
            value={form.channel}
            options={[
              ["messenger", "Messenger"],
              ["whatsapp", "WhatsApp"],
              ["phone", t("Phone")],
              ["other", t("Other")],
            ]}
            onChange={(channel) => set("channel", channel)}
          />
          <Field label={t("Mobile number")}>
            <input type="tel" inputMode="tel" maxLength={20} autoComplete="off" value={form.phone} onChange={(e) => set("phone", e.target.value)} />
          </Field>
          <Field label={t("Buyer's name")}>
            <input maxLength={80} autoComplete="off" value={form.name} onChange={(e) => set("name", e.target.value)} />
          </Field>
          <Field label={t("Address")}>
            <textarea rows={2} maxLength={300} value={form.address} onChange={(e) => set("address", e.target.value)} />
          </Field>
          <Segmented
            label={t("Where it goes")}
            value={form.place}
            options={[
              ["inside", t("Inside Dhaka")],
              ["outside", t("Outside Dhaka")],
            ]}
            onChange={(place) => set("place", place)}
          />
          {form.place === "outside" && (
            <Field label={t("District")}>
              <input maxLength={60} value={form.district} onChange={(e) => set("district", e.target.value)} />
            </Field>
          )}
          <Field label={t("Note (optional)")}>
            <input maxLength={500} value={form.note} onChange={(e) => set("note", e.target.value)} />
          </Field>
          <label className="flex items-start gap-2">
            <input type="checkbox" checked={form.confirmed} onChange={(e) => set("confirmed", e.target.checked)} />
            <span>
              {t("The buyer has already agreed")}
              <span className="soft block">{form.confirmed ? t("Saved as confirmed, ready to pack.") : t("Saved to wait for a confirmation call.")}</span>
            </span>
          </label>
          <div className="mt-2 flex justify-between gap-2">
            <span>{t("Products")}</span>
            <strong>{takaShown(itemsTotal(form.lines))}</strong>
          </div>
          <p className="soft m-0!">{t("The delivery charge is added when you save.")}</p>
          <Problem text={action.error} />
          <button type="submit" disabled={!!needed || action.busy}>
            <Check size={16} aria-hidden /> {t("Save order")}
          </button>
          {needed && <p className="soft m-0!">{t(needed)}</p>}
        </form>
      </div>
    </>
  )
}
