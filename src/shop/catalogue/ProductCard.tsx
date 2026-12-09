import { t } from "@/shop/i18n/t"
import { ProductImage } from "@/shop/ui/ProductImage"
import type { CardData } from "./card"
import { Price } from "./Price"

type Props = { product: CardData; /** The first pictures on the page: loaded at once, with high priority. */ priority?: boolean }

// A card is an <article>; its regions are its direct children, in order: picture, title (the link), content.
// The picture has a fixed shape so nothing jumps while it loads (ProductImage: why a plain <img>); its look is in page-card.css.
export function ProductCard({ product, priority = false }: Props) {
  return (
    <article className="card">
      <ProductImage src={product.imageUrl} alt={product.title} size={400} priority={priority} framed={false} />
      <h3>
        <a className="card-link" href={`/product/${product.handle}`}>
          {product.title}
        </a>
      </h3>
      <div>
        <Price minor={product.priceMinor} currencyCode={product.currencyCode} wasMinor={product.wasMinor} from={product.fromPrice} />
        {product.soldOut ? <p className="sold-out">{t("stock.out")}</p> : null}
      </div>
    </article>
  )
}
