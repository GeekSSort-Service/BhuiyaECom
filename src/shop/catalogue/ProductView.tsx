import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"
import { formatMoney } from "@/shop/money/money"
import type { ProductDetail } from "./detail"
import { Price } from "./Price"

/**
 * The product page: pictures, name, price, stock and words. Buying (the bag) comes in a later slice. Plain <img> for the same
 * reason as the card: the API's picture addresses are absolute and per environment.
 */
export function ProductView({ product }: { product: ProductDetail }) {
  const cheapest = [...product.variants].sort((a, b) => a.priceMinor - b.priceMinor)[0]
  const prices = new Set(product.variants.map((v) => v.priceMinor))
  return (
    <article className="product">
      <nav className="trail" aria-label={t("product.trail")}>
        <ol role="list">
          <li>
            <a href="/">{t("nav.home")}</a>
          </li>
          {product.categories.map((c) => (
            <li key={c.id}>
              <a href={`/category/${c.handle}`}>{c.name}</a>
            </li>
          ))}
        </ol>
      </nav>
      <div className="product-gallery">
        {product.images.length > 0 ? (
          product.images.map((image, index) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={image.id}
              src={image.url}
              alt={product.title}
              width={800}
              height={800}
              loading={index === 0 ? undefined : "lazy"}
              fetchPriority={index === 0 ? "high" : undefined}
              decoding="async"
            />
          ))
        ) : (
          <div className="media" aria-hidden="true" />
        )}
      </div>
      <div className="product-info">
        <PageTitle>{product.title}</PageTitle>
        {product.subtitle ? <p className="product-subtitle">{product.subtitle}</p> : null}
        {cheapest ? <Price minor={cheapest.priceMinor} currencyCode={product.currencyCode} wasMinor={cheapest.wasMinor} from={prices.size > 1} /> : null}
        {product.soldOut ? <p className="sold-out">{t("card.soldOut")}</p> : null}
        {product.hasChoice ? (
          <ul className="options" role="list" aria-label={t("product.options")}>
            {product.variants.map((v) => (
              <li key={v.id}>
                <span>{v.title}</span> <span>{formatMoney(v.priceMinor, product.currencyCode)}</span>
                {v.soldOut ? <span className="sold-out">{t("card.soldOut")}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {product.description ? <p className="product-description">{product.description}</p> : null}
      </div>
    </article>
  )
}
