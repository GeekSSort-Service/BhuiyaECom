import type { CategoryLink } from "@/shop/catalogue/categories"
import { t } from "@/shop/i18n/t"
import type { HelpContactProps } from "@/shop/info/HelpContact"
import type { SocialLink } from "@/shop/info/contact"
import type { LegalSlug } from "@/shop/pages/legal"
import { PaymentBadges } from "@/shop/shell/FooterBadges"
import { BrandMark } from "./BrandMark"
import { FooterContact } from "./footer/FooterContact"
import { FooterPromises } from "./footer/FooterPromises"
import { FooterToTop } from "./footer/FooterToTop"

// The shop's footer. Presentational: the layout reads the data (src/shop/layout/footer/data.ts, legal.ts) and passes it in.
// Everything that depends on the owner (categories, contact, social accounts, legal pages, tagline) shows only when it is
// there; nothing is invented (no phone, hours, delivery times or "free delivery" of our own).

// Our own labels for the owner's legal pages (never the post titles); the layout passes only the pages that are published.
const legalLabel: Record<LegalSlug, string> = {
  terms: t("footer.legal.terms"),
  privacy: t("footer.legal.privacy"),
  returns: t("footer.legal.returns"),
  "delivery-policy": t("footer.legal.delivery-policy"),
}

const helpLinks = [
  { label: t("footer.helpCentre"), href: "/help" },
  { label: t("footer.track"), href: "/track" },
  { label: t("footer.coverage"), href: "/coverage" },
]

type LinkGroup = { id: string; title: string; links: { label: string; href: string }[] }

// a long list (the Shop column with its categories) runs in two columns on a wide screen, so the footer stays short
const LONG_LIST = 5

function LinkColumn({ group }: { group: LinkGroup }) {
  return (
    <nav className="footer-column" data-long={group.links.length > LONG_LIST || undefined} aria-labelledby={group.id}>
      <h2 id={group.id} className="footer-heading">
        {group.title}
      </h2>
      <ul role="list">
        {group.links.map((link) => (
          <li key={link.href}>
            <a href={link.href}>{link.label}</a>
          </li>
        ))}
      </ul>
    </nav>
  )
}

export type SiteFooterProps = {
  legalPages?: readonly LegalSlug[]
  categories?: readonly CategoryLink[]
  contact?: HelpContactProps | null
  socials?: readonly SocialLink[]
  /** The owner's own tagline from Settings; ours when it is empty. */
  tagline?: string
}

export function SiteFooter({ legalPages = [], categories = [], contact, socials, tagline }: SiteFooterProps) {
  const name = t("shop.name")
  const groups: LinkGroup[] = [
    {
      id: "footer-shop",
      title: t("footer.shop"),
      links: [...categories.map((c) => ({ label: c.name, href: `/category/${c.handle}` })), { label: t("footer.categories"), href: "/category" }],
    },
    { id: "footer-help", title: t("footer.help"), links: helpLinks },
  ]
  if (legalPages.length > 0) groups.push({ id: "footer-legal", title: t("footer.legal"), links: legalPages.map((slug) => ({ label: legalLabel[slug], href: `/pages/${slug}` })) })

  return (
    <footer className="site-footer">
      <FooterPromises />
      <div className="footer-main">
        <div className="footer-brand">
          <p className="footer-name">
            <BrandMark />
            <span>{name}</span>
          </p>
          <p className="footer-tagline">{tagline?.trim() || t("footer.tagline")}</p>
          <FooterContact contact={contact} socials={socials} />
        </div>
        <div className="footer-columns">
          {groups.map((group) => (
            <LinkColumn key={group.id} group={group} />
          ))}
        </div>
      </div>
      <div className="footer-base">
        <p className="footer-copy">{t("footer.copyright", { year: new Date().getFullYear(), name })}</p>
        <PaymentBadges methods={[t("footer.cod")]} className="footer-pay" />
        <div className="footer-base-end">
          <FooterToTop />
          <a className="footer-staff" href="/admin">
            {t("footer.staff")}
          </a>
        </div>
      </div>
      <p className="footer-wordmark" aria-hidden="true">
        {name}
      </p>
    </footer>
  )
}
