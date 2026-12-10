import { t } from "@/shop/i18n/t"
import type { LegalSlug } from "@/shop/pages/legal"
import { BrandMark } from "./BrandMark"

// Only links to pages the shop has or will have. Slots the owner must fill before they appear (never invent them):
//   Help:  the help-line number and hours (tel: link), an e-mail address
//   About: the shop's address, social accounts (44 px round links), owner pages (/pages/about...) once the store API serves them
//   Bottom row: payment method marks other than cash on delivery, once the shop takes them
const columns = [
  {
    title: t("footer.shop"),
    links: [
      { label: t("footer.home"), href: "/" },
      { label: t("footer.search"), href: "/search" },
      { label: t("footer.categories"), href: "/category" },
    ],
  },
  {
    title: t("footer.help"),
    links: [
      { label: t("footer.helpCentre"), href: "/help" },
      { label: t("footer.coverage"), href: "/coverage" },
      { label: t("footer.track"), href: "/track" },
    ],
  },
]

// Our own labels for the owner's legal pages (never the post titles); the layout passes only the pages that are published.
const legalLabel: Record<LegalSlug, string> = {
  terms: t("footer.legal.terms"),
  privacy: t("footer.legal.privacy"),
  returns: t("footer.legal.returns"),
  "delivery-policy": t("footer.legal.delivery-policy"),
}

export function SiteFooter({ legalPages = [] }: { legalPages?: readonly LegalSlug[] }) {
  return (
    <footer className="site-footer">
      <div className="footer-inner">
        <div className="footer-brand">
          <p className="footer-name">
            <BrandMark />
            <span>{t("shop.name")}</span>
          </p>
          <p className="footer-tagline">{t("footer.tagline")}</p>
        </div>
        {columns.map((column) => (
          <div key={column.title} className="footer-column">
            <h2>{column.title}</h2>
            <ul role="list">
              {column.links.map((link) => (
                <li key={link.href}>
                  <a href={link.href}>{link.label}</a>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <div className="footer-column">
          <h2>{t("footer.about")}</h2>
          <p>{t("footer.aboutText")}</p>
        </div>
      </div>
      <div className="footer-base">
        <p>{t("footer.copyright", { year: new Date().getFullYear(), name: t("shop.name") })}</p>
        {legalPages.length > 0 && (
          <nav className="footer-legal" aria-label={t("footer.legal")}>
            <ul role="list">
              {legalPages.map((slug) => (
                <li key={slug}>
                  <a href={`/pages/${slug}`}>{legalLabel[slug]}</a>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <p className="footer-pay">
          <span className="sr-only">{t("footer.pay")}: </span>
          <span className="pay-chip">{t("footer.cod")}</span>
        </p>
        <a className="footer-staff" href="/admin">
          {t("footer.staff")}
        </a>
      </div>
    </footer>
  )
}
