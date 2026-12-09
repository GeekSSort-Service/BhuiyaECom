// How every e-mail looks, chosen once: a style, the logo, a colour and the lines at the bottom. The footer lines come
// from Shop settings, so nothing is typed twice. The example beside it is drawn by the server, as the e-mail will be.

import { useEffect, useState, type ChangeEvent } from "react"
import { post, upload, type Schemas } from "../api"
import { toast } from "../components/ui/kit"
import { hiddenFromCustomers } from "../logic/emailDesign"
import { words } from "../lang"
import { logoPicture } from "../logic/pictures"
import { Problem, useAction } from "../ui"

const t = words("messages")

type Read = Schemas["MessagesRead"]
type Design = Schemas["MessageDesign"]
type Preview = Schemas["MessagePreview"]

const STYLES = [
  { value: "band", name: "Colour top", what: "A band of your colour with your logo on it." },
  { value: "plain", name: "Plain white", what: "White, with a line of your colour." },
  { value: "soft", name: "Soft", what: "Rounded and centred, on a warm background." },
] as const

export const PARTS: [string, string][] = [
  ["phone", "Phone"],
  ["address", "Address"],
  ["whatsapp", "WhatsApp"],
  ["facebook", "Facebook"],
  ["instagram", "Instagram"],
  ["youtube", "YouTube"],
  ["tiktok", "TikTok"],
]

/** What the server keeps; the logo is its path, the rest as typed. */
const toSend = (d: Design) => ({ style: d.style, colour: d.colour, logo: d.logo ?? null, footer: d.footer, note: d.note })

export function EmailDesign({ read, onSaved }: { read: Read; onSaved: () => void }) {
  const [design, setDesign] = useState<Design>(read.design)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [wrong, setWrong] = useState("")
  const action = useAction()
  const changed = JSON.stringify(toSend(design)) !== JSON.stringify(toSend(read.design))
  // the example is the "order received" e-mail, as it is worded now
  const sample = read.templates.find((one) => one.key === "email.order_placed")
  const set = (part: Partial<Design>) => setDesign((now) => ({ ...now, ...part }))
  const drawn = JSON.stringify(toSend(design))

  useEffect(() => {
    if (!sample) return
    const timer = setTimeout(() => {
      post<Preview>("/admin/messages/preview", {
        key: sample.key,
        subject: sample.subject,
        body: sample.body,
        heading: sample.heading,
        button: sample.button,
        button_label: sample.button_label,
        button_url: sample.button_url,
        design: JSON.parse(drawn) as object,
      }).then(
        (shown) => (setPreview(shown), setWrong("")),
        (problem: Error) => setWrong(problem.message),
      )
    }, 300)
    return () => clearTimeout(timer)
  }, [drawn, sample])

  const chooseLogo = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    // so that the same file can be chosen again
    event.target.value = ""
    if (!file) return
    void action.run(async () => {
      const done = await upload(await logoPicture(file))
      set({ logo: done.path, logo_url: done.url })
    })
  }
  const save = () =>
    action.run(async () => {
      await post("/admin/messages/design", toSend(design))
      toast(t("E-mail design saved"))
      onSaved()
    })

  return (
    <section className="card min-w-0">
      <p className="soft mt-0!">{t("Choose once: every e-mail the shop sends uses it.")}</p>
      <div className="emails-edit">
        <div className="min-w-0">
          <fieldset className="till-screens">
            <legend>{t("Style")}</legend>
            {STYLES.map((s) => (
              <label key={s.value} className={`pay-choice ${design.style === s.value ? "chosen" : ""}`}>
                <input type="radio" name="email-style" value={s.value} checked={design.style === s.value} onChange={() => set({ style: s.value })} />
                <span className={`email-shape ${s.value}`} style={{ "--shade": design.colour } as object} aria-hidden>
                  <i />
                </span>
                <span className="min-w-0">
                  <strong className="block">{t(s.name)}</strong>
                  <span className="block text-[12.5px] text-(--tx3)">{t(s.what)}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <div className="row">
            <span className="font-semibold">{t("Logo")}</span>
            {design.logo_url && <img src={design.logo_url} alt={t("Your logo")} className="email-logo" />}
            <label className="email-upload">
              <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={action.busy} onChange={chooseLogo} />
              {design.logo ? t("Change logo") : t("Upload logo")}
            </label>
            {design.logo && (
              <button type="button" className="quiet" onClick={() => set({ logo: null, logo_url: null })}>
                {t("Remove")}
              </button>
            )}
          </div>

          <p className="soft mt-0!">{t("A PNG with a see-through background looks best.")}</p>
          {design.logo_url && hiddenFromCustomers(design.logo_url) && (
            <p className="m-0! text-[13px] text-(--warn)">{t("Customers cannot see the logo yet: this server has no public address. They see the shop's name instead.")}</p>
          )}

          <label className="row">
            <span className="font-semibold">{t("Colour")}</span>
            <input type="color" className="email-colour" value={design.colour} onChange={(e) => set({ colour: e.target.value })} />
          </label>

          <fieldset className="email-parts">
            <legend>{t("At the bottom of each e-mail")}</legend>
            {PARTS.map(([part, name]) => {
              const filled = design.filled.includes(part)
              return (
                <label key={part} className="row m-0!">
                  <input
                    type="checkbox"
                    className="w-auto!"
                    checked={filled && design.footer.includes(part)}
                    disabled={!filled}
                    onChange={(e) => set({ footer: e.target.checked ? [...design.footer, part] : design.footer.filter((p) => p !== part) })}
                  />
                  <span className={filled ? "" : "soft"}>{t(name)}</span>
                </label>
              )
            })}
          </fieldset>
          {design.filled.length < PARTS.length && (
            <p className="soft mt-0!">
              {t("Greyed out: not filled in yet.")} <a href="#/settings/shop">{t("Add in Shop details")}</a>
            </p>
          )}
          <label className="field">
            <span>{t("A line of your own (optional)")}</span>
            <input value={design.note} maxLength={200} onChange={(e) => set({ note: e.target.value })} placeholder={t("Thank you for shopping with us")} />
          </label>

          <Problem text={action.error || wrong} />
          <div className="row">
            <button type="button" disabled={action.busy || !changed || !!wrong} onClick={save}>
              {t("Save design")}
            </button>
            {changed && (
              <button type="button" className="quiet" onClick={() => setDesign(read.design)}>
                {t("Undo changes")}
              </button>
            )}
          </div>
        </div>
        <div className="min-w-0">
          <strong>{t("Preview")}</strong>
          {preview?.html && <iframe title={t("E-mail preview")} sandbox="" srcDoc={preview.html} className="emails-frame" />}
        </div>
      </div>
    </section>
  )
}
