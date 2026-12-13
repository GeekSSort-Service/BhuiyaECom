import { t } from "@/shop/i18n/t"

/** The most pages a made-up address may ask for (a page is 24 products): keeps the offset sane. */
const MAX_PAGE = 1000

/** The page number of `?page=`: a whole number of 1 or more (the first when it is anything else); the first value when sent twice. */
export function pageFrom(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw
  if (!value || !/^\d+$/.test(value)) return 1
  return Math.min(Math.max(Number(value), 1), MAX_PAGE)
}

type Props = { page: number; pages: number; hrefFor: (page: number) => string }

/** Previous / next links with "Page 2 of 5": plain links, so every page has its own address and works without JavaScript. */
export function Pagination({ page, pages, hrefFor }: Props) {
  if (pages <= 1) return null
  return (
    <nav className="pagination" aria-label={t("pages.nav")}>
      {page > 1 ? (
        <a className="pagination-link" href={hrefFor(page - 1)} rel="prev">
          {t("pages.prev")}
        </a>
      ) : null}
      <span className="pagination-status" aria-current="page">
        {t("pages.of", { page, pages })}
      </span>
      {page < pages ? (
        <a className="pagination-link" href={hrefFor(page + 1)} rel="next">
          {t("pages.next")}
        </a>
      ) : null}
    </nav>
  )
}
