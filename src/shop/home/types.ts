/** A banner as GET /store/banners sends it (server/openapi/store-phase1.yaml). Pictures are full addresses. */
export type Banner = {
  id: string
  title: string
  /** "" for a pill (menu words only): such a banner has no picture to show. */
  image: string
  image_mobile: string | null
  /** "/categories/x", "/products/x", "/store" or "https://...". */
  link: string | null
  /** Slides only; null = the storefront's own words. */
  button_label: string | null
  placement: string
}

/** A category tile on the home page. The API has no category pictures yet, so `imageUrl` is usually null. */
export type CategoryTile = { id: string; name: string; handle: string; imageUrl: string | null }
