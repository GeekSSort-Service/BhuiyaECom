import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"

export default function NotFound() {
  return (
    <>
      <PageTitle>{t("notFound.title")}</PageTitle>
      <p>
        <a href="/">{t("notFound.home")}</a>
      </p>
    </>
  )
}
