// "Sort by": the orders a list can be in, as links (each order has its own address, so it works without JavaScript and can be
// shared). The one the list is in now is ticked and marked. Server-safe: the page says where each link goes.
import { t } from "@/shop/i18n/t"
import { ChipLink } from "@/shop/ui/Chip"
import { SORTS, type SortKey } from "./sort"

type Props = { current: SortKey; hrefFor: (key: SortKey) => string }

export function SortChips({ current, hrefFor }: Props) {
  return (
    <nav aria-label={t("sort.label")} className="sort-chips">
      <span className="sort-chips-label" aria-hidden="true">
        {t("sort.label")}
      </span>
      <ul role="list" className="sort-chips-list">
        {SORTS.map((sort) => (
          <li key={sort.key}>
            <ChipLink href={hrefFor(sort.key)} current={sort.key === current}>
              {t(sort.label)}
            </ChipLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
