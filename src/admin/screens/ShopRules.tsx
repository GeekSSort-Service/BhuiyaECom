// Settings › Shop rules (spec/03 2.7): how much a cashier may take off a sale, and the owner's phone for the message
// sent when the day is closed. The owner's; the server reads the limit from the login's role on every sale.

import { useEffect, useState, type FormEvent } from "react"
import { get, post, type Schemas } from "../api"
import { toast } from "../components/ui/kit"
import { known, words } from "../lang"
import { phoneTyped, phoneValid } from "../logic/till"
import { Problem, useAction, useLoad } from "../ui"

const t = words("settings")

/** The three till screens, each with a small drawing of its shape. */
const SCREENS = [
  { value: "tiles", name: "Picture tiles", what: "Tap a product to add it. Best for a small range, and on a phone." },
  { value: "list", name: "Typing list", what: "Scan or type a code or name; one row for each product. Payment is the next step." },
  { value: "one_screen", name: "One screen", what: "The typing list with payment always open beside it, and a key for each action." },
] as const

function Shape({ value }: { value: (typeof SCREENS)[number]["value"] }) {
  return (
    <span className={`till-shape ${value}`} aria-hidden>
      <i />
      <i />
    </span>
  )
}

export function ShopRules() {
  const rules = useLoad(() => get<Schemas["ShopRules"]>("/admin/shop-rules"), [])
  const [limit, setLimit] = useState("")
  const [phone, setPhone] = useState("")
  const [screen, setScreen] = useState("tiles")
  const action = useAction(["cashier_discount_max", "owner_phone"])
  useEffect(() => {
    if (!rules.data) return
    setLimit(rules.data.cashier_discount_max == null ? "" : String(rules.data.cashier_discount_max))
    setPhone(rules.data.owner_phone ?? "")
    setScreen(rules.data.till_layout)
  }, [rules.data])

  const percent = limit.trim() === "" ? null : /^\d{1,3}$/.test(limit.trim()) ? Number(limit.trim()) : NaN
  const limitWrong = percent !== null && (Number.isNaN(percent) || percent > 100)
  const phoneWrong = phone !== "" && !phoneValid(phone)
  // what the server refused, said in the same place as the screen's own check
  const limitRefused = action.problemAt("cashier_discount_max")
  const phoneRefused = action.problemAt("owner_phone")
  const save = (e: FormEvent) => {
    e.preventDefault()
    if (limitWrong || phoneWrong) return
    void action.run(async () => {
      await post<Schemas["ShopRules"]>("/admin/shop-rules", { cashier_discount_max: percent, owner_phone: phone || null, till_layout: screen })
      toast(t("Shop rules saved"))
      rules.again()
    })
  }

  return (
    <section className="card">
      <h2 className="m-0!">{t("Shop rules")}</h2>
      <p className="soft mt-0.5! mb-4!">{t("For the till. The owner is never limited.")}</p>
      <Problem text={rules.error} />
      {rules.data && (
        <form className="grid max-w-[520px] gap-3" onSubmit={save}>
          <fieldset className="till-screens">
            <legend>{t("Counter sale screen")}</legend>
            {SCREENS.map((s) => (
              <label key={s.value} className={`pay-choice ${screen === s.value ? "chosen" : ""}`}>
                <input type="radio" name="till-screen" value={s.value} checked={screen === s.value} onChange={() => setScreen(s.value)} />
                <Shape value={s.value} />
                <span className="min-w-0">
                  <strong className="block">{t(s.name)}</strong>
                  <span className="block text-[12.5px] text-(--tx3)">{t(s.what)}</span>
                </span>
              </label>
            ))}
            <p className="soft m-0!">{t("A phone always shows the picture tiles. A till that is already open changes the next time it is opened.")}</p>
          </fieldset>
          <label className="field">
            <span>{t("Most a cashier may take off a sale (percent)")}</span>
            <input inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} placeholder={t("No limit")} aria-invalid={limitWrong || !!limitRefused} aria-describedby={`${action.prefix}-limit`} />
            <span id={`${action.prefix}-limit`} className={limitWrong || limitRefused ? "text-(--bad)" : "soft"}>{limitWrong ? t("0 to 100, or empty for no limit.") : limitRefused ? known(limitRefused) : t("Empty: no limit. 0: a cashier gives no discount. Line and bill discounts count together.")}</span>
          </label>
          <label className="field">
            <span>{t("Owner's mobile, for the day-closed SMS")}</span>
            <input inputMode="numeric" value={phone} onChange={(e) => setPhone(phoneTyped(e.target.value))} placeholder="01XXXXXXXXX" aria-invalid={phoneWrong || !!phoneRefused} aria-describedby={`${action.prefix}-phone`} />
            <span id={`${action.prefix}-phone`} className={phoneWrong || phoneRefused ? "text-(--bad)" : "soft"}>
              {phoneWrong ? t("A mobile number has 11 digits and starts with 01.") : phoneRefused ? known(phoneRefused) : rules.data.sms_connected ? t("Each closing sends one SMS with the day's figures.") : t("Not connected: no SMS provider is set up on the server yet. The message is kept in E-mails → Send log, where you can send it again after adding one.")}
            </span>
          </label>
          <Problem text={action.error} />
          <div>
            <button type="submit" disabled={action.busy || limitWrong || phoneWrong}>
              {t("Save")}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
