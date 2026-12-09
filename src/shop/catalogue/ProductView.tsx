import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"
import { formatMoney } from "@/shop/money/money"
import { Breadcrumb } from "@/shop/ui/Breadcrumb"
import { ProductImage } from "@/shop/ui/ProductImage"
import type { ProductDetail } from "./detail"
import { Price } from "./Price"

/**
 * The product page: pictures, name, price, stock and words. Buying (the bag) comes in a later slice: its controls go in a
 * `.product-buy` block after the price (the slot is styled in product-page.css). Pictures: ProductImage (why a plain <img>).
 * The trail ends with the product itself as the current page. Several pictures swipe sideways on a phone, so the row is a named
 * group the keyboard can reach and scroll; one picture is just a picture.
 */
export function ProductView({ product }: { product: ProductDetail }) {
  const cheapest = [...product.variants].sort((a, b) => a.priceMinor - b.priceMinor)[0]
  const prices = new Set(product.variants.map((v) => v.priceMinor))
  const several = product.images.length > 1
  return (
    <article className="product">
      <Breadcrumb
        className="trail"
        items={[
          { label: t("nav.home"), href: "/" },
          ...product.categories.map((c) => ({ label: c.name, href: `/category/${c.handle}` })),
          { label: product.title, href: `/product/${product.handle}` },
        ]}
      />
      <div
        className="product-gallery"
        {...(several ? { role: "group", "aria-label": t("product.pictures", { name: product.title }), tabIndex: 0 } : {})}
      >
        {product.images.length > 0 ? (
          product.images.map((image, index) => (
            <ProductImage key={image.id} src={image.url} alt={product.title} size={800} priority={index === 0} framed={false} />
          ))
        ) : (
          <ProductImage src={null} alt={product.title} framed={false} />
        )}
      </div>
      <div className="product-info">
        <PageTitle>{product.title}</PageTitle>
        {product.subtitle ? <p className="product-subtitle">{product.subtitle}</p> : null}
        <div className="product-price">
          {cheapest ? <Price minor={cheapest.priceMinor} currencyCode={product.currencyCode} wasMinor={cheapest.wasMinor} from={prices.size > 1} /> : null}
          {product.soldOut ? <p className="sold-out">{t("stock.out")}</p> : <p className="in-stock">{t("stock.in")}</p>}
        </div>
        {product.hasChoice ? (
          <ul className="options" role="list" aria-label={t("product.options")}>
            {product.variants.map((v) => (
              <li key={v.id}>
                <span className="option-title">{v.title}</span> <span className="option-price">{formatMoney(v.priceMinor, product.currencyCode)}</span>
                {v.soldOut ? <span className="sold-out">{t("stock.out")}</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {product.description ? <p className="product-description">{product.description}</p> : null}
      </div>
    </article>
  )
}
