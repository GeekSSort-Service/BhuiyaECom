import { useEffect, useState, type FormEvent } from "react"
import { Truck } from "lucide-react"
import { get, post, type Schemas } from "../api"
import { PageHead } from "../components/ui/kit"
import { words } from "../lang"
import { paisaToTaka, takaToPaisa } from "../logic/money"
import { Field, FieldError, Problem, useAction, useLoad } from "../ui"

const t = words("settings")

export function Delivery() {
  const { data, error } = useLoad(() => get<Schemas["DeliveryCharges"]>("/admin/delivery"), [])
  const [inside, setInside] = useState("")
  const [outside, setOutside] = useState("")
  const [freeOver, setFreeOver] = useState("")
  const [saved, setSaved] = useState("")
  const action = useAction(["inside_fee_paisa", "outside_fee_paisa", "free_over_paisa"])

  useEffect(() => {
    if (!data) return
    setInside(paisaToTaka(data.inside_fee_paisa))
    setOutside(paisaToTaka(data.outside_fee_paisa))
    setFreeOver(paisaToTaka(data.free_over_paisa))
  }, [data])

  const save = (event: FormEvent) => {
    event.preventDefault()
    setSaved("")
    action.run(async () => {
      const amount = (text: string) => {
        const paisa = takaToPaisa(text)
        if (paisa === null) throw new Error(t("Type each amount in whole taka"))
        return paisa
      }
      await post("/admin/delivery", { inside_fee_paisa: amount(inside), outside_fee_paisa: amount(outside), free_over_paisa: amount(freeOver) } satisfies Schemas["DeliveryChange"])
      setSaved(t("Saved. The website shows it within a minute."))
    })
  }

  return (
    <form onSubmit={save}>
      <PageHead title={t("Delivery charges")} icon={Truck} sub={t("What a shopper pays for delivery. The website shows a change within a minute.")} />
      <Field label={t("Inside Dhaka (৳)")}>
        <input inputMode="numeric" required value={inside} onChange={(e) => setInside(e.target.value)} {...action.box("inside_fee_paisa")} />
        <FieldError of={action} name="inside_fee_paisa" />
      </Field>
      <Field label={t("Outside Dhaka (৳)")}>
        <input inputMode="numeric" required value={outside} onChange={(e) => setOutside(e.target.value)} {...action.box("outside_fee_paisa")} />
        <FieldError of={action} name="outside_fee_paisa" />
      </Field>
      <Field label={t("Free delivery from (৳, 0 = never)")}>
        <input inputMode="numeric" required value={freeOver} onChange={(e) => setFreeOver(e.target.value)} {...action.box("free_over_paisa")} />
        <FieldError of={action} name="free_over_paisa" />
      </Field>
      <Problem text={error || action.error} />
      {saved && <p className="done">{saved}</p>}
      <button type="submit" disabled={action.busy}>
        {t("Save")}
      </button>
    </form>
  )
}
