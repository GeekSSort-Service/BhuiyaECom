// Where a banner can go, in plain words (spec/07 §2.1.1, spec/08 §2.16). The server's list is `BannerPlace`; the
// `Record` below fails to compile if a place is missing here.
import type { Schemas } from "../api"

export type Place = Schemas["BannerPlace"]

/** How the spot is drawn in the picture of the page. */
export type Shape = "slide" | "wide" | "strip" | "squares" | "brands" | "tiles" | "app" | "pill" | "gone"

export type PlaceInfo = {
  name: string
  /** What the shopper sees there. */
  says: string
  /** How many pictures the website shows there. */
  count: string
  /** The picture size that fits: width × height in pixels. `null`: words only, or not shown. */
  size: [number, number] | null
  /** A different picture for phones can be added. */
  phone: boolean
  shape: Shape
  /** Another name of the same spot. */
  same?: Place
}

const WIDE = (name: string, says: string): PlaceInfo => ({ name, says, count: "Any number, one under the other", size: [1600, 400], phone: true, shape: "wide" })

export const PLACES: Record<Place, PlaceInfo> = {
  slide: { name: "Slide in the big slider", says: "A tall picture in the slider at the top, with a headline and a button.", count: "Up to 6, after the shop's own first slide", size: [1040, 1008], phone: false, shape: "slide" },
  after_hero: { name: "Big poster under the slider", says: "A wide picture right under the slider. Several take turns.", count: "Up to 5, taking turns", size: [1600, 400], phone: true, shape: "wide" },
  strip: { name: "Thin strip", says: "A thin picture across the page, good for one short message.", count: "1", size: [1600, 160], phone: false, shape: "strip" },
  deals: { name: "Deal squares", says: "Square pictures side by side, for deals.", count: "Up to 4", size: [800, 800], phone: false, shape: "squares" },
  after_categories: WIDE("Wide poster after the categories", "A wide picture after Shop by category."),
  after_best_sellers: WIDE("Wide poster after top products", "A wide picture after the top products."),
  after_trending: { ...WIDE("Wide poster after top products", "A wide picture after the top products."), same: "after_best_sellers" },
  after_new_arrivals: { ...WIDE("Wide poster after top products", "A wide picture after the top products."), same: "after_best_sellers" },
  brands: { name: "Brand tiles", says: "Wide tiles for brands, in one or two rows.", count: "3 or 6", size: [1200, 520], phone: true, shape: "brands" },
  offers: { name: "Offer squares", says: "Square pictures side by side, for offers.", count: "Up to 4", size: [800, 800], phone: false, shape: "squares" },
  after_shelves: WIDE("Wide poster after the category shelves", "A wide picture after the shelves of each category."),
  concerns: { name: "Small tiles", says: "Small square tiles, for example one per need or skin type.", count: "6 to 8", size: [600, 600], phone: false, shape: "tiles" },
  after_why: WIDE("Wide poster after “Why shop with us”", "A wide picture after the reasons to shop here."),
  after_faq: WIDE("Wide poster after the quick answers", "A wide picture after the questions and answers."),
  after_blog: WIDE("Wide poster after the blog", "A wide picture near the bottom, after the blog."),
  app: { name: "Phone app slider", says: "A picture in the slider of the phone app, not on the website.", count: "Up to 5", size: [800, 400], phone: false, shape: "app" },
  pill: { name: "Menu pill", says: "Coloured words in the website's menu, such as “Sale”. No picture.", count: "Up to 3", size: null, phone: false, shape: "pill" },
  after_reviews: { name: "Old place (after reviews)", says: "This place is no longer on the home page.", count: "–", size: null, phone: false, shape: "gone" },
  after_order_story: { name: "Old place (after how ordering works)", says: "This place is no longer on the home page.", count: "–", size: null, phone: false, shape: "gone" },
}

/** The home page from top to bottom: grey parts that are always there, and the spots for banners. */
export const PAGE: ({ part: string } | { spot: Place })[] = [
  { part: "Menu" },
  { spot: "slide" },
  { spot: "after_hero" },
  { spot: "strip" },
  { spot: "deals" },
  { part: "Shop by category" },
  { spot: "after_categories" },
  { part: "Top products" },
  { spot: "after_best_sellers" },
  { part: "All products" },
  { spot: "brands" },
  { spot: "offers" },
  { part: "Category shelves" },
  { spot: "after_shelves" },
  { spot: "concerns" },
  { part: "Why shop with us" },
  { spot: "after_why" },
  { part: "Quick answers" },
  { spot: "after_faq" },
  { part: "Blog" },
  { spot: "after_blog" },
  { part: "Footer" },
]

/** Not on the home page. */
export const ELSEWHERE: Place[] = ["app", "pill"]

/** The spot a place is drawn at (two old names share one spot). */
export const spotOf = (place: Place): Place => PLACES[place].same ?? place

/** A banner at this place shows nowhere. */
export const isGone = (place: Place) => PLACES[place].shape === "gone"

export const placeName = (place: string) => PLACES[place as Place]?.name ?? place

/** "wide" or "square", for the hint under the picture. */
export function pictureHint(place: Place) {
  const size = PLACES[place].size
  if (!size) return ""
  const [w, h] = size
  const kind = w > h * 1.5 ? "wide" : h > w * 1.5 ? "tall" : "square"
  return `A ${kind} picture works best: make it about ${w} wide and ${h} tall.`
}
