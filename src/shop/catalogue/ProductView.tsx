import { ProductRail } from "@/shop/home/ProductRail"
import { t } from "@/shop/i18n/t"
import { formatMoney } from "@/shop/money/money"
import { PageTitle } from "@/shop/layout/PageTitle"
import { Breadcrumb } from "@/shop/ui/Breadcrumb"
import { DiscountFlag } from "@/shop/ui/DiscountFlag"
import { SHOP_TIME_ZONE } from "@/shop/order/time"
import { BoughtTogether } from "@/shop/bundles/BoughtTogether"
import type { Bundle } from "@/shop/bundles/bundle"
import { ProductReviews, type ReviewActions } from "@/shop/reviews/ProductReviews"
import { RatingLine } from "@/shop/reviews/RatingLine"
import type { ReviewPage } from "@/shop/reviews/review"
import { BuyBox } from "./BuyBox"
import type { CardData } from "./card"
import type { ProductDetail } from "./detail"
import { ProductAssurances } from "./ProductAssurances"
import { ProductDetails } from "./ProductDetails"
import { RecentlyViewed, RecordView } from "@/shop/shell/RecentlyViewed"
import type { RecentItem } from "@/shop/shell/recent"
import { StickyBuyBar } from "./StickyBuyBar"
import { ProductGallery } from "./ProductGallery"

/**
 * The product page: the trail, the pictures (ProductGallery), then the facts: name (the page's h1 and the skip-link target),
 * subtitle, the buy box (price, stock, options, Add to bag: the client island) and the words (ProductDetails). The trail ends
 * with the product itself as the current page. Layout: product-page.css (two columns from 48rem, the facts stick beside the
 * pictures).
 */
type Props = {
  product: ProductDetail
  /** More products from the same category (never this one). */
  related?: CardData[]
  /** The product's reviews; leave out when they could not be read (the section is then not drawn). */
  reviews?: ReviewPage
  /** The bundles on offer that hold this product ("Frequently bought together"). */
  bundles?: Bundle[]
  /** Writing a review and voting (Server Actions, from the route); without them the reviews can only be read. */
  reviewActions?: ReviewActions
}

/** What this browser remembers of a product it opened: enough for a card. The cheapest option can be a "from" price. */
const recent = (product: ProductDetail): RecentItem => {
  const open = product.variants.filter((v) => !v.soldOut)
  const best = [...(open.length > 0 ? open : product.variants)].sort((a, b) => a.priceMinor - b.priceMinor)[0]
  return {
    handle: product.handle,
    title: product.title,
    imageUrl: product.images[0]?.url ?? null,
    priceMinor: best?.priceMinor ?? 0,
    wasMinor: best?.wasMinor ?? null,
    currencyCode: product.currencyCode,
    fromPrice: product.hasChoice,
  }
}

export function ProductView({ product, related = [], bundles = [], reviews, reviewActions }: Props) {
  const category = product.categories[0]
  // the biggest saving among the options that can be bought
  const saved = Math.max(0, ...product.variants.filter((v) => !v.soldOut && v.wasMinor !== null).map((v) => (v.wasMinor ?? 0) - v.priceMinor))
  return (
    <>
    <article className="product">
      <Breadcrumb
        className="trail"
        items={[
          { label: t("nav.home"), href: "/" },
          ...product.categories.map((c) => ({ label: c.name, href: `/category/${c.handle}` })),
          { label: product.title, href: `/product/${product.handle}` },
        ]}
      />
      {/* its own block, so the sticky buy box stops where the pictures end instead of sliding over the sections below */}
      <div className="product-top">
        <ProductGallery
        images={product.images}
        title={product.title}
        soldOut={product.soldOut}
        flag={saved > 0 ? <DiscountFlag aria-hidden text={t("card.off", { amount: formatMoney(saved, product.currencyCode) })} className="absolute start-4 top-0" /> : null}
      />
      <div className="product-info">
        {category ? (
          <a className="product-category" href={`/category/${category.handle}`}>
            {category.name}
          </a>
        ) : null}
        <PageTitle>{product.title}</PageTitle>
        {reviews ? <RatingLine summary={reviews.summary} /> : null}
        {product.subtitle ? <p className="product-subtitle">{product.subtitle}</p> : null}
        <BuyBox product={product} />
        <ProductAssurances />
      </div>
      </div>
      <BoughtTogether bundles={bundles} currencyCode={product.currencyCode} currentProductId={product.id} />
      <ProductDetails product={product} more={reviews ? [{ id: "product-reviews", label: t("reviews.title") }] : []}>
        {reviews ? <ProductReviews page={reviews} productId={product.id} timeZone={SHOP_TIME_ZONE} shopName={t("shop.name")} actions={reviewActions} /> : null}
      </ProductDetails>
      <StickyBuyBar product={product} />
      {/* remembers this product in this browser; the rail below shows the other ones */}
      <RecordView product={recent(product)} />
    </article>
    {category && related.length > 0 ? (
      <ProductRail id="related" title={t("product.more", { name: category.name })} products={related} seeAllHref={`/category/${category.handle}`} />
    ) : null}
    <RecentlyViewed exclude={product.handle} />
    </>
  )
}
