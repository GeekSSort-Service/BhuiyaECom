import { t } from "@/shop/i18n/t"
import { Skeleton } from "@/shop/ui/Skeleton"

// Shown while a page that is read fresh for each shopper (a category, a search, a product, the bag) is on its way. The grey shapes keep
// the room of a title and a grid of cards, so nothing jumps when the page arrives. Said once, politely, not once per shape.
export default function Loading() {
  return (
    <div role="status">
      <span className="sr-only">{t("ui.loading")}</span>
      <div className="mb-4 w-1/3">
        <Skeleton shape="line" count={1} className="!h-8" />
      </div>
      <div className="product-grid">
        <Skeleton shape="card" count={8} />
      </div>
    </div>
  )
}
