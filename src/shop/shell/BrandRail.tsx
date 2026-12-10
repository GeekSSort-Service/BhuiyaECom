// "Shop by brand": a sideways row of logo tiles, each a link. Same row, snap and back/more buttons as ProductRail (its CSS and
// RailControls), with more tiles in view. A brand with no logo yet shows its name in words on a tinted tile, so it never
// looks like a broken picture. Logos load lazily; their alt text is the brand name (the link's name).
import { Arrow } from "@/shop/home/Arrow"
import { RailControls } from "@/shop/home/ScrollControls"
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"

export type BrandTile = { name: string; imageUrl: string | null; href: string }

type Props = { id: string; brands: BrandTile[]; title?: string; seeAllHref?: string | null }

const tile =
  "flex aspect-[8/5] w-full items-center justify-center overflow-hidden rounded-lg border border-line bg-card p-2 no-underline shadow-card " +
  "transition-[translate,box-shadow,border-color] duration-180 ease-out-soft hover:border-brand-tint-strong hover:shadow-raised " +
  "motion-safe:hover:-translate-y-0.5 forced-colors:border-[CanvasText]"

export function BrandRail({ id, brands, title = t("shell.brands.title"), seeAllHref }: Props) {
  if (brands.length === 0) return null
  const titleId = `brands-${id}-title`
  const trackId = `brands-${id}-track`
  return (
    <section className="home-section rail" data-variant="plain">
      <div className="rail-panel">
        <div className="section-head">
          <h2 id={titleId} className="section-title">
            {title}
          </h2>
          {seeAllHref ? (
            <a className="see-all" href={seeAllHref}>
              {t("rail.seeAll")} <span className="sr-only">{title}</span>
              <Arrow />
            </a>
          ) : null}
        </div>
        <div className="rail-body">
          <RailControls trackId={trackId} />
          <ul
            id={trackId}
            className="rail-track [--rail-visible:2.6] @min-[36rem]:[--rail-visible:3.6] @min-[46rem]:[--rail-visible:5] @min-[58rem]:[--rail-visible:6] @min-[72rem]:[--rail-visible:7]"
            role="list"
            aria-labelledby={titleId}
          >
            {brands.map((brand) => (
              <li key={brand.href}>
                <a href={brand.href} className={cn(tile, !brand.imageUrl && "border-brand-tint-strong bg-brand-tint hover:bg-brand-tint-strong")}>
                  {brand.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={brand.imageUrl} alt={brand.name} width={160} height={100} loading="lazy" decoding="async" className="size-full object-contain" />
                  ) : (
                    <span className="text-center font-display text-sm leading-tight font-extrabold text-brand-deep @min-[46rem]:text-[0.9375rem]">
                      {brand.name}
                    </span>
                  )}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}
