import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"
import { Breadcrumb } from "@/shop/ui/Breadcrumb"
import { BuyBox } from "./BuyBox"
import type { ProductDetail } from "./detail"
import { ProductDetails } from "./ProductDetails"
import { ProductGallery } from "./ProductGallery"

/**
 * The product page: the trail, the pictures (ProductGallery), then the facts: name (the page's h1 and the skip-link target),
 * subtitle, the buy box (price, stock, options, Add to bag: the client island) and the words (ProductDetails). The trail ends
 * with the product itself as the current page. Layout: product-page.css (two columns from 48rem, the facts stick beside the
 * pictures).
 */
export function ProductView({ product }: { product: ProductDetail }) {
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
      <ProductGallery images={product.images} title={product.title} soldOut={product.soldOut} />
      <div className="product-info">
        <PageTitle>{product.title}</PageTitle>
        {product.subtitle ? <p className="product-subtitle">{product.subtitle}</p> : null}
        <BuyBox product={product} />
        <ProductDetails description={product.description} />
      </div>
    </article>
  )
}
