// "Show only": the filters a list can have (in stock, on sale), as links: each goes to the same list with that filter switched, so it
// works without JavaScript and can be shared. A filter that is on is ticked and marked. Server-safe: the page says where each link goes.
import { t } from "@/shop/i18n/t"
import { ChipLink } from "@/shop/ui/Chip"
import type { Filters } from "./listing"

type Props = { value: Filters; hrefFor: (next: Filters) => string }

export function FilterChips({ value, hrefFor }: Props) {
  return (
    <nav aria-label={t("filter.label")} className="sort-chips">
      <span className="sort-chips-label" aria-hidden="true">
        {t("filter.label")}
      </span>
      <ul role="list" className="sort-chips-list">
        <li>
          <ChipLink href={hrefFor({ ...value, inStock: !value.inStock })} current={value.inStock}>
            {t("filter.inStock")}
          </ChipLink>
        </li>
        <li>
          <ChipLink href={hrefFor({ ...value, onSale: !value.onSale })} current={value.onSale}>
            {t("filter.onSale")}
          </ChipLink>
        </li>
      </ul>
    </nav>
  )
}
