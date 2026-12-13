// "Frequently bought together": the bundles on offer that hold this product, each a BundleCard with the product marked
// "This item". Server-safe; only the add button is a client island.
import { t } from "@/shop/i18n/t"
import type { Bundle } from "./bundle"
import { BundleCard } from "./BundleCard"

type Props = { bundles: Bundle[]; currencyCode: string; /** The product being looked at, marked "This item" in the list. */ currentProductId: string }

export function BoughtTogether({ bundles, currencyCode, currentProductId }: Props) {
  if (bundles.length === 0) return null
  return (
    <section id="product-bundle" aria-labelledby="product-bundle-title" className="product-bundles">
      <h2 id="product-bundle-title">{t("bundle.title")}</h2>
      <div className="bundle-list">
        {bundles.map((bundle) => (
          <BundleCard key={bundle.id} bundle={bundle} currencyCode={currencyCode} currentProductId={currentProductId} headingLevel={3} />
        ))}
      </div>
    </section>
  )
}
