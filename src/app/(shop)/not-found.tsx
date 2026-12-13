import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"

export default function NotFound() {
  return (
    <div className="lost">
      {/* an empty bag with a question leaf: decorative, the title says it all */}
      <svg className="lost-art" aria-hidden="true" focusable="false" viewBox="0 0 120 120" width="120" height="120">
        <circle cx="60" cy="60" r="56" className="lost-art-disc" />
        <path d="M60 44c-1-14 7-24 24-26 .6 16-8.6 25.4-24 26Z" className="lost-art-leaf" />
        <path d="M30 44h60l-5 41a7 7 0 0 1-7 6H42a7 7 0 0 1-7-6Z" className="lost-art-bag" />
        <path d="M49 60a11 11 0 0 1 22 0c0 7-11 7-11 14M60 82v.5" className="lost-art-mark" />
      </svg>
      <PageTitle>{t("notFound.title")}</PageTitle>
      <p>
        <a className="btn" href="/">
          {t("notFound.home")}
        </a>
      </p>
    </div>
  )
}
