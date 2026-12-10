// The large picture in a category hero: the owner's own picture when there is one (a square tile picture, cropped round),
// else the department's line drawing (src/shop/home/glyphs) on a soft disc with a dotted ring. A sub-category shows its
// department's drawing ("Baked Beans" would otherwise match bread). Always decorative: the h1 beside it names the category. Colours come from the hero's tone (CSS custom properties), so this file has none.
import { glyphDrawing } from "@/shop/home/glyphs"

type Props = {
  /** The department's name (the category's own, for a department): it picks the drawing, or the letter when none fits. */
  department: string
  imageUrl?: string | null
}

const SIZE = 160

export function CategoryArt({ department, imageUrl }: Props) {
  if (imageUrl) {
    return (
      <span className="cat-hero-art" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={imageUrl} alt="" width={SIZE * 2} height={SIZE * 2} decoding="async" />
      </span>
    )
  }
  const drawing = glyphDrawing(department)
  return (
    <span className="cat-hero-art" aria-hidden="true">
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} focusable="false" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <circle className="cat-art-disc" cx="80" cy="80" r="70" />
        <circle className="cat-art-ring" cx="80" cy="80" r="77" strokeWidth="1.5" strokeDasharray="1.5 7" />
        <path className="cat-art-leaf" d="M128 30c-9 .5-14 5.5-14.5 14 8.5-.5 13.5-5.5 14.5-14Zm-14.5 14 7-7" strokeWidth="2" />
        <circle className="cat-art-dot" cx="27" cy="120" r="4.5" />
        <circle className="cat-art-dot" cx="40" cy="136" r="2.5" />
        {drawing ? (
          // the 24-unit drawing scaled to 84 units, centred on the disc
          <g className="cat-art-glyph" transform="translate(38 38) scale(3.5)" strokeWidth="1.3">
            {drawing}
          </g>
        ) : (
          <text className="cat-art-letter" x="80" y="82" textAnchor="middle" dominantBaseline="central">
            {department.trim().charAt(0).toUpperCase()}
          </text>
        )}
      </svg>
    </span>
  )
}
