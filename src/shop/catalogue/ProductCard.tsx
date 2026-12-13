import { AddToBagButton } from "@/shop/bag/AddToBagButton"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { DiscountFlag } from "@/shop/ui/DiscountFlag"
import { ProductImage } from "@/shop/ui/ProductImage"
import type { CardData } from "./card"
import { Price } from "./Price"

type Props = { product: CardData; /** The first pictures on the page: loaded at once, with high priority. */ priority?: boolean }

// A card is an <article>; its regions are its direct children, in order: picture, title (the link), content.
// The picture has a fixed shape so nothing jumps while it loads (ProductImage: why a plain <img>); its look is in page-card.css.
// A server component: the add button is its only client island. Several options = "Choose options" (a link to the product
// page); sold out = the button says so and cannot be pressed, and the picture is greyed (data-sold-out, page-card.css).
export function ProductCard({ product, priority = false }: Props) {
  const href = `/product/${product.handle}`
  // the saving as one amount; not on a "From" card, where the variants differ. The old price is already named for a screen reader.
  const saved = !product.fromPrice && product.wasMinor && product.wasMinor > product.priceMinor ? product.wasMinor - product.priceMinor : 0
  return (
    <article className="card" data-sold-out={product.soldOut || undefined}>
      <ProductImage src={product.imageUrl} alt={product.title} size={400} priority={priority} framed={false} />
      {saved > 0 ? <DiscountFlag aria-hidden text={t("card.off", { amount: formatMoney(saved, product.currencyCode) })} className="absolute start-3 top-0" /> : null}
      <h3>
        <a className="card-link" href={href}>
          {product.title}
        </a>
      </h3>
      <div>
        <Price minor={product.priceMinor} currencyCode={product.currencyCode} wasMinor={product.wasMinor} from={product.fromPrice} />
        <AddToBagButton
          variantId={product.hasChoice ? null : product.variantId}
          title={product.title}
          max={product.maxQuantity}
          soldOut={product.soldOut}
          chooseHref={href}
          className="w-full"
        />
      </div>
    </article>
  )
}
