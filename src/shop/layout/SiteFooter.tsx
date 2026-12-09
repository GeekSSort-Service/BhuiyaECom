import { t } from "@/shop/i18n/t"

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <p>{t("shop.name")}</p>
      <a href="/admin">{t("footer.staff")}</a>
    </footer>
  )
}
