import { t } from "@/shop/i18n/t"

/** What a category page shows when nothing is in it yet (the owner keeps departments that are still being stocked): a kind word and a way on. */
export function EmptyShelf({ text }: { text: string }) {
  return (
    <div className="empty-shelf">
      <svg className="empty-shelf-art" aria-hidden="true" focusable="false" viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 18h36M6 34h36M10 18V8m28 10V8M10 34v6m28-6v6" />
        <path d="M15 34v-8h8v8m4 0v-5h6v5" />
      </svg>
      <p className="empty-shelf-title">{text}</p>
      <p className="empty-shelf-text">{t("category.emptyHint")}</p>
      <p className="empty-shelf-links">
        <a className="empty-shelf-link" href="/category">
          {t("category.emptyAll")}
        </a>
        <a className="empty-shelf-link" href="/">
          {t("category.emptyHome")}
        </a>
      </p>
    </div>
  )
}
