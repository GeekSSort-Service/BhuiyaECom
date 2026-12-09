import { t } from "@/shop/i18n/t"
import type { CardData } from "./card"
import { ProductCard } from "./ProductCard"

/** Only the first two pictures get high priority: more would dilute it (the `optimize-image-priority` guide). */
const PRIORITY_PICTURES = 2

export function ProductGrid({ products, label, emptyText }: { products: CardData[]; label: string; emptyText?: string }) {
  if (products.length === 0) return <p className="empty">{emptyText ?? t("catalogue.empty")}</p>
  return (
    // role="list": Safari drops the list meaning of a list that has no bullets
    <ul className="product-grid" role="list" aria-label={label}>
      {products.map((product, index) => (
        <li key={product.id}>
          <ProductCard product={product} priority={index < PRIORITY_PICTURES} />
        </li>
      ))}
    </ul>
  )
}
