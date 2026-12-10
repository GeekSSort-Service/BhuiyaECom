import { t } from "@/shop/i18n/t"

/** A plain GET form to /search: it works without JavaScript, and the result address can be shared. */
export function SearchForm({ defaultValue }: { defaultValue?: string }) {
  return (
    <form className="search-form" role="search" action="/search" method="get">
      <input className="search-input" type="search" name="q" aria-label={t("search.label")} placeholder={t("search.placeholder")} defaultValue={defaultValue} maxLength={100} autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search" />
      <button className="search-submit" type="submit" aria-label={t("search.submit")}>
        <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
      </button>
    </form>
  )
}
