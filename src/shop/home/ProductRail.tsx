import type { CardData } from "@/shop/catalogue/card"
import { ProductCard } from "@/shop/catalogue/ProductCard"
import { t } from "@/shop/i18n/t"
import { Arrow } from "./Arrow"
import { RailControls } from "./ScrollControls"

export type RailChip = { label: string; href: string; /** The chip for the page the shopper is on. */ current?: boolean }
/** A tall picture beside a deal panel (wide screens only). Words in the picture must also be in `alt`. Upload at 480x880. */
export type RailPromo = { image: string; alt: string; href?: string | null }

type Props = {
  /** Unique on the page, url-safe (a collection handle): makes the element ids. */
  id: string
  title: string
  products: CardData[]
  seeAllHref?: string | null
  /** "deal": a tinted panel, with an optional promo picture beside it and category links above the row. No countdowns. */
  variant?: "plain" | "deal"
  promo?: RailPromo | null
  chips?: RailChip[]
}

/** A titled row of product cards that scrolls sideways, with back/more buttons when it overflows. */
export function ProductRail({ id, title, products, seeAllHref, variant = "plain", promo, chips = [] }: Props) {
  if (products.length === 0) return null
  const titleId = `rail-${id}-title`
  const trackId = `rail-${id}-track`
  return (
    <section className="home-section rail" data-variant={variant}>
      {variant === "deal" && promo ? <Promo promo={promo} /> : null}
      <div className="rail-panel">
        <div className="section-head">
          <h2 id={titleId} className="section-title">
            {title}
          </h2>
          {seeAllHref ? (
            <a className="see-all" href={seeAllHref}>
              {t("rail.seeAll")}{" "}
              <span className="sr-only">{title}</span>
              <Arrow />
            </a>
          ) : null}
        </div>
        {chips.length > 0 ? (
          <ul className="rail-chips" role="list">
            {chips.map((chip) => (
              <li key={chip.href}>
                <a href={chip.href} aria-current={chip.current ? "page" : undefined}>
                  {chip.label}
                </a>
              </li>
            ))}
          </ul>
        ) : null}
        <div className="rail-body">
          <RailControls trackId={trackId} />
          <ul id={trackId} className="rail-track" role="list" aria-labelledby={titleId}>
            {products.map((product) => (
              <li key={product.id}>
                <ProductCard product={product} />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

function Promo({ promo }: { promo: RailPromo }) {
  // eslint-disable-next-line @next/next/no-img-element
  const picture = <img src={promo.image} alt={promo.alt} width={480} height={880} loading="lazy" decoding="async" />
  return promo.href ? (
    <a className="rail-promo" href={promo.href}>
      {picture}
    </a>
  ) : (
    <div className="rail-promo">{picture}</div>
  )
}
