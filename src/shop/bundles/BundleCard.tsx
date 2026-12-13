// One bundle: its parts (a picture, the name as a link, the option, how many, the price inside the bundle), what it costs against
// buying the parts apart, and one button that puts the whole bundle in the bag. Used on a product page (BoughtTogether, under its
// h2, so h3) and on the value packs page (under the h1, so h2). Server-safe; only the button is a client island.
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { ProductImage } from "@/shop/ui/ProductImage"
import type { Bundle } from "./bundle"
import { AddBundleButton } from "./AddBundleButton"

type Props = {
  bundle: Bundle
  currencyCode: string
  /** The product being looked at, marked "This item"; none on a list of packs. */
  currentProductId?: string
  headingLevel: 2 | 3
}

export function BundleCard({ bundle, currencyCode, currentProductId, headingLevel }: Props) {
  const Heading = headingLevel === 2 ? "h2" : "h3"
  return (
    <article className="bundle" aria-labelledby={`bundle-${bundle.id}`}>
      <header className="bundle-head">
        <Heading id={`bundle-${bundle.id}`}>{bundle.title}</Heading>
        {bundle.badge ? <span className="bundle-badge">{bundle.badge}</span> : null}
      </header>
      <ul className="bundle-parts" aria-label={t("bundle.parts")}>
        {bundle.parts.map((part) => (
          <li key={`${part.productId}-${part.variantId}`}>
            <ProductImage src={part.imageUrl} alt="" size={160} framed={false} className="bundle-picture" />
            <div className="bundle-part">
              {part.productId === currentProductId ? <span className="bundle-this">{t("bundle.thisItem")}</span> : null}
              <a href={`/product/${part.handle}`}>{part.title}</a>
              {part.variantTitle ? <span className="bundle-muted">{part.variantTitle}</span> : null}
              <span className="bundle-muted">
                {t("bag.each", { price: formatMoney(part.bundleUnitMinor, currencyCode) })}
                {part.quantity > 1 ? <> · <span>× {part.quantity}</span></> : null}
              </span>
            </div>
          </li>
        ))}
      </ul>
      <div className="bundle-buy">
        <p className="bundle-price">
          <span className="bundle-price-label">{t("bundle.price")}</span>
          <strong>{formatMoney(bundle.totalMinor, currencyCode)}</strong>
          <s aria-hidden="true">{formatMoney(bundle.originalMinor, currencyCode)}</s>
          <span className="sr-only">{t("price.was", { price: formatMoney(bundle.originalMinor, currencyCode) })}</span>
        </p>
        <p className="bundle-save">{t("bundle.save", { amount: formatMoney(bundle.savingMinor, currencyCode), percent: bundle.savingPercent })}</p>
        {bundle.available ? null : <p className="bundle-muted">{t("bundle.outNote")}</p>}
        <AddBundleButton bundleId={bundle.id} title={bundle.title} available={bundle.available} />
      </div>
    </article>
  )
}
