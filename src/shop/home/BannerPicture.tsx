import type { Banner } from "./types"

/** Narrow screens get the phone picture when the owner uploaded one (one breakpoint for page chrome: 48rem). */
const PHONE = "(max-width: 47.99rem)"

type Props = {
  banner: Banner
  /** Intrinsic size of the wide and phone pictures, so the browser reserves the space before they load. */
  size: { width: number; height: number; phoneWidth: number; phoneHeight: number }
  /** "high": the LCP picture; "hidden": above the fold but out of sight (a later slide); "lazy": below the fold. */
  load: "high" | "hidden" | "lazy"
}

// A plain <img> on purpose (as in ProductCard): the API gives absolute addresses of a host that differs per environment.
export function BannerPicture({ banner, size, load }: Props) {
  return (
    <picture>
      {banner.image_mobile ? <source media={PHONE} srcSet={banner.image_mobile} width={size.phoneWidth} height={size.phoneHeight} /> : null}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={banner.image}
        alt={banner.title}
        width={size.width}
        height={size.height}
        loading={load === "high" ? undefined : "lazy"}
        fetchPriority={load === "high" ? "high" : load === "hidden" ? "low" : undefined}
        decoding="async"
      />
    </picture>
  )
}
