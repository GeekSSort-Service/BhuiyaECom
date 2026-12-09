import { t } from "@/shop/i18n/t"

export function SiteHeader() {
  return (
    <header className="site-header">
      <a className="skip-link" href="#content">
        {t("nav.skip")}
      </a>
      <div className="site-header-bar">
        <a className="brand" href="/">
          {t("shop.name")}
        </a>
        <nav aria-label={t("nav.main")}>
          <ul role="list">
            <li>
              <a href="/">{t("nav.home")}</a>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  )
}
