import { t } from "@/shop/i18n/t"
import type { CardData } from "./card"
import { Price } from "./Price"

type Props = { product: CardData; /** The first pictures on the page: loaded at once, with high priority. */ priority?: boolean }

// A card is an <article>; its regions are its direct children, in order: picture, title (the link), content.
// The picture has a fixed shape so nothing jumps while it loads. A plain <img> on purpose: the API gives absolute picture
// addresses of a host that next/image would have to be told about per environment; revisit when real pictures exist.
export function ProductCard({ product, priority = false }: Props) {
  return (
    <article className="card">
      {product.imageUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={product.imageUrl}
          alt={product.title}
          width={400}
          height={400}
          loading={priority ? undefined : "lazy"}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
        />
      ) : (
        <div className="media" aria-hidden="true" />
      )}
      <h3>
        <a className="card-link" href={`/product/${product.handle}`}>
          {product.title}
        </a>
      </h3>
      <div>
        <Price minor={product.priceMinor} currencyCode={product.currencyCode} wasMinor={product.wasMinor} from={product.fromPrice} />
        {product.soldOut ? <p className="sold-out">{t("card.soldOut")}</p> : null}
      </div>
    </article>
  )
}
