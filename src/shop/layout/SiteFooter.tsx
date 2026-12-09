import { t } from "@/shop/i18n/t"
import { BrandMark } from "./BrandMark"

// The full footer (help, payments, contact columns) comes with M3 (docs/storefront-design.md, "Footer"); this is its first row.
export function SiteFooter() {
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
        <a className="footer-staff" href="/admin">
          {t("footer.staff")}
        </a>
      </div>
    </footer>
  )
}
