// The shop's own contact details on the help page. Nothing is invented: each line shows only when the owner has given it,
// and with nothing given the box is not drawn at all.
import { t } from "@/shop/i18n/t"

export type HelpContactProps = {
  /** e.g. { label: "7000 0000", href: "tel:+67570000000" } */
  phone?: { label: string; href: string }
  email?: string
  hours?: string
  address?: string
  /** A link to the shop on a map; used only when it starts with https://. */
  mapUrl?: string
}

export function HelpContact({ phone, email, hours, address, mapUrl }: HelpContactProps) {
  const mail = email?.trim()
  const map = mapUrl?.trim()
  const rows = [
    phone?.label.trim() ? { term: t("help.contact.phone"), detail: <a href={phone.href}>{phone.label}</a> } : null,
    mail ? { term: t("help.contact.email"), detail: <a href={`mailto:${mail}`}>{mail}</a> } : null,
    hours?.trim() ? { term: t("help.contact.hours"), detail: hours } : null,
    address?.trim() ? { term: t("help.contact.address"), detail: address } : null,
    map?.startsWith("https://") ? { term: t("help.contact.map"), detail: <a href={map}>{t("help.contact.mapLink")}</a> } : null,
  ].filter((row) => row !== null)
  if (rows.length === 0) return null
  return (
    <section className="help-contact" aria-labelledby="help-contact">
      <h2 id="help-contact">{t("help.contact.title")}</h2>
      <dl>
        {rows.map((row) => (
          <div key={row.term}>
            <dt>{row.term}</dt>
            <dd>{row.detail}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
