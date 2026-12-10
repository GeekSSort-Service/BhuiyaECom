import { t } from "@/shop/i18n/t"
import { Arrow } from "./Arrow"
import { BannerPicture } from "./BannerPicture"
import { CategoryGlyph } from "./glyphs"
import { HeroArt } from "./HeroArt"
import { CategoryTiles } from "./CategoryTiles"
import { CarouselControls } from "./ScrollControls"
import type { Banner, CategoryTile } from "./types"

const TRACK = "hero-track"
/** As many rows (44 px each) as fit beside a 3:1 slide on a wide screen, so the slide is barely cropped. */
const AISLES = 7
/** Wide 3:1, phone 2:1: upload slides at 1500x500 and 800x400 (docs/storefront-design.md). */
const SIZE = { width: 1500, height: 500, phoneWidth: 800, phoneHeight: 400 }

type Props = {
  /** Banners of placement "slide", in the server's order. Banners without a picture are left out. */
  banners: Banner[]
  /** Top categories: the list beside the carousel (wide screens only) and the tiles under it; none = neither. */
  categories?: CategoryTile[]
  /** The brand panel's headline level: "h1" when the page has no other title. */
  titleAs?: "h1" | "h2"
}

/**
 * The first screen, laid out like the big grocery sites: the category list on the left, then the owner's slides (or the brand
 * panel when there are none, so it is never empty) with a row of category tiles right under them.
 */
export function Hero({ banners, categories = [], titleAs = "h2" }: Props) {
  const slides = banners.filter((b) => b.image)
  return (
    <div className="hero">
      {categories.length > 0 ? <Aisles categories={categories.slice(0, AISLES)} /> : null}
      <div className="hero-main">
        {slides.length > 0 ? <Carousel slides={slides} /> : <BrandPanel titleAs={titleAs} />}
        <CategoryTiles categories={categories} inline />
      </div>
    </div>
  )
}

function Carousel({ slides }: { slides: Banner[] }) {
  const total = slides.length
  return (
    <section className="hero-carousel" aria-roledescription="carousel" aria-label={t("home.hero.label")}>
      {total > 1 ? <CarouselControls trackId={TRACK} count={total} /> : null}
      {/* focusable so the keyboard can scroll it even when no slide has a link */}
      <div id={TRACK} className="hero-track" tabIndex={0} role="group" aria-label={t("home.hero.label")}>
        {slides.map((banner, i) => (
          <div key={banner.id} className="hero-slide" role="group" aria-roledescription="slide" aria-label={t("home.hero.slide", { n: i + 1, total })}>
            {banner.link ? (
              <a className="hero-link" href={banner.link}>
                <BannerPicture banner={banner} size={SIZE} load={i === 0 ? "high" : "hidden"} />
                <span className="hero-cta">
                  {banner.button_label || t("home.hero.cta")}
                  <Arrow />
                </span>
              </a>
            ) : (
              <BannerPicture banner={banner} size={SIZE} load={i === 0 ? "high" : "hidden"} />
            )}
          </div>
        ))}
      </div>
    </section>
  )
}

function BrandPanel({ titleAs: Title }: { titleAs: "h1" | "h2" }) {
  return (
    <div className="hero-brand">
      <div className="hero-copy">
        <p className="hero-eyebrow">{t("home.hero.eyebrow")}</p>
        <Title className="hero-title">{t("home.hero.title")}</Title>
        <p className="hero-text">{t("home.hero.text")}</p>
        <a className="hero-button" href="#products">
          {t("home.hero.cta")}
          <Arrow />
        </a>
      </div>
      <HeroArt />
    </div>
  )
}

function Aisles({ categories }: { categories: CategoryTile[] }) {
  return (
    <nav className="hero-aisles" aria-label={t("home.aisles")}>
      <ul role="list">
        {categories.map((c) => (
          <li key={c.id}>
            <a href={`/category/${c.handle}`}>
              <span className="aisle-art" aria-hidden="true">
                <CategoryGlyph name={c.name} />
              </span>
              {c.name}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
