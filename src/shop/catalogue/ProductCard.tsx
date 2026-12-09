import { AddToBagButton } from "@/shop/bag/AddToBagButton"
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
  return (
    <article className="card" data-sold-out={product.soldOut || undefined}>
      <ProductImage src={product.imageUrl} alt={product.title} size={400} priority={priority} framed={false} />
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
