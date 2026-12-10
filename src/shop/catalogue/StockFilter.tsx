// "Show only: In stock" for a list that is already one filter (the deals page is everything on sale, so an "On sale" chip there
// would do nothing). Same look and behaviour as FilterChips: a link that switches the filter, ticked and marked when on.
import { t } from "@/shop/i18n/t"
import { ChipLink } from "@/shop/ui/Chip"

export function StockFilter({ inStock, href }: { inStock: boolean; href: string }) {
  return (
    <nav aria-label={t("filter.label")} className="sort-chips">
      <span className="sort-chips-label" aria-hidden="true">
        {t("filter.label")}
      </span>
      <ul role="list" className="sort-chips-list">
        <li>
          <ChipLink href={href} current={inStock}>
            {t("filter.inStock")}
          </ChipLink>
        </li>
      </ul>
    </nav>
  )
}
