// The product page's buy parts for the gallery (src/shop/catalogue): pictures, options and the buy box, with a pretend bag.
// Sample data only; dev only.
import { BuyBox } from "@/shop/catalogue/BuyBox"
import type { DetailVariant } from "@/shop/catalogue/detail"
import { ProductGallery } from "@/shop/catalogue/ProductGallery"
import { detail, sampleImage } from "@/shop/testing/fixtures"
import { DemoBag } from "./bag-demo"
import { PickerDemo } from "./buy-demo"
import type { GallerySection } from "./sections"

const pictures = [
  { id: "g1", url: sampleImage("Front", "#E8D2A6", 800) },
  { id: "g2", url: sampleImage("Back", "#FFBE3D", 800) },
  { id: "g3", url: sampleImage("Label", "#9CC8F0", 800) },
  { id: "g4", url: sampleImage("Inside", "#2E7D32", 800) },
]
export const sampleVariants: DetailVariant[] = [
  { id: "variant_31", title: "1 kg", priceMinor: 650, wasMinor: 790, soldOut: false, maxQuantity: 40 },
  { id: "variant_32", title: "5 kg", priceMinor: 2900, wasMinor: null, soldOut: false, maxQuantity: 3 },
  { id: "variant_33", title: "10 kg", priceMinor: 5400, wasMinor: null, soldOut: true, maxQuantity: 0 },
]
const box = "max-w-[30rem] rounded-xl border border-line bg-card p-5 shadow-card"

export const buySections: GallerySection[] = [
  {
    id: "product-gallery",
    title: "Product pictures",
    note: "Several (swipe, arrows on the focused row, thumbnails, back/next from 48rem); one; none.",
    render: () => (
      <div className="grid gap-6 [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
        <ProductGallery images={pictures} title="Rice sample" />
        <ProductGallery images={pictures.slice(0, 1)} title="Tea sample" />
        <ProductGallery images={[]} title="Salt sample" />
      </div>
    ),
  },
  {
    id: "variant-picker",
    title: "Option picker",
    note: "Radio chip-cards: picked (tick, tint, doubled edge), another option, sold out (dashed, in words).",
    render: () => <PickerDemo variants={sampleVariants} />,
  },
  {
    id: "buy-box",
    title: "Buy box",
    note: "Options: pick 5 kg to see 'Only 3 left'; one option (no picker); sold out.",
    render: () => (
      <div className="grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(min(100%,22rem),1fr))]">
        <DemoBag>
          <div className={box}>
            <BuyBox product={detail({ title: "Rice sample", hasChoice: true, currencyCode: "pgk", variants: sampleVariants })} />
          </div>
        </DemoBag>
        <DemoBag>
          <div className={box}>
            <BuyBox product={detail({ title: "Tea sample", currencyCode: "pgk", variants: [{ id: "variant_41", title: "one", priceMinor: 1250, wasMinor: null, soldOut: false, maxQuantity: 60 }] })} />
          </div>
        </DemoBag>
        <DemoBag>
          <div className={box}>
            <BuyBox product={detail({ title: "Bread sample", soldOut: true, currencyCode: "pgk", variants: [{ id: "variant_42", title: "one", priceMinor: 450, wasMinor: null, soldOut: true, maxQuantity: 0 }] })} />
          </div>
        </DemoBag>
      </div>
    ),
  },
]
