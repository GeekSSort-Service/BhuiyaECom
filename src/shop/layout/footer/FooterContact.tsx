// The owner's contact details and social accounts in the footer, from Settings (src/shop/info/contact.ts). Each line shows only
// when it is set; with nothing set the block is not drawn and the footer closes up around it. Social accounts are words, not
// logos (other businesses' marks, RULES 3.12).
import type { ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import type { HelpContactProps } from "@/shop/info/HelpContact"
import type { SocialLink } from "@/shop/info/contact"
import { ShellIcon, type ShellIconName } from "@/shop/shell/ShellIcon"

type Line = { key: string; icon: ShellIconName; term: string; detail: ReactNode }

function linesOf({ phone, email, hours, address, mapUrl }: HelpContactProps): Line[] {
  const mail = email?.trim()
  const map = mapUrl?.trim()
  const place = address?.trim()
  const lines: (Line | null)[] = [
    phone?.label.trim() ? { key: "phone", icon: "phone", term: t("footer.contact.call"), detail: <a href={phone.href}>{phone.label}</a> } : null,
    mail ? { key: "email", icon: "mail", term: t("footer.contact.write"), detail: <a href={`mailto:${mail}`}>{mail}</a> } : null,
    hours?.trim() ? { key: "hours", icon: "clock", term: t("footer.contact.hours"), detail: hours } : null,
    place || map?.startsWith("https://")
      ? {
          key: "address",
          icon: "pin",
          term: t("footer.contact.visit"),
          detail: (
            <>
              {place && <span className="footer-contact-address">{place}</span>}
              {map?.startsWith("https://") && <a href={map}>{t("help.contact.mapLink")}</a>}
            </>
          ),
        }
      : null,
  ]
  return lines.filter((line) => line !== null)
}

export function FooterContact({ contact, socials = [] }: { contact?: HelpContactProps | null; socials?: readonly SocialLink[] }) {
  const lines = contact ? linesOf(contact) : []
  if (lines.length === 0 && socials.length === 0) return null
  const name = t("shop.name")
  return (
    <section className="footer-contact" aria-labelledby="footer-contact">
      <h2 id="footer-contact" className="footer-heading">
        {t("footer.contact")}
      </h2>
      {lines.length > 0 && (
        <dl>
          {lines.map((line) => (
            <div key={line.key}>
              <dt>
                <ShellIcon name={line.icon} size={18} />
                {line.term}
              </dt>
              <dd>{line.detail}</dd>
            </div>
          ))}
        </dl>
      )}
      {socials.length > 0 && (
        <ul role="list" className="footer-social" aria-label={t("footer.social", { name })}>
          {socials.map((link) => {
            const network = t(`footer.social.${link.network}`)
            return (
              <li key={link.network}>
                <a href={link.href} aria-label={t("footer.social.on", { name, network })}>
                  {network}
                  <ShellIcon name="arrow-out" size={16} />
                </a>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
