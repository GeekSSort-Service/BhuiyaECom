import { BannerPicture } from "./BannerPicture"
import type { Banner } from "./types"

/** Wide 4:1, phone 2:1: upload at 1600x400 and 800x400 (docs/storefront-design.md). */
const SIZE = { width: 1600, height: 400, phoneWidth: 800, phoneHeight: 400 }

/** A wide picture banner between sections, a link when it has one. No banner (or no picture) = nothing at all. */
export function PromoBanner({ banner }: { banner: Banner | null | undefined }) {
  if (!banner?.image) return null
  const picture = <BannerPicture banner={banner} size={SIZE} load="lazy" />
  return banner.link ? (
    <a className="home-section promo" href={banner.link}>
      {picture}
    </a>
  ) : (
    <div className="home-section promo">{picture}</div>
  )
}
