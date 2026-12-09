import type { ReactNode } from "react"

// Line drawings for a category that has no picture yet (the API has none today). Chosen by words in the category's name;
// a name that matches nothing shows its first letter instead. 24x24, drawn with currentColor so the tile picks the colour.
const glyphs: { name: string; words: RegExp; draw: ReactNode }[] = [
  {
    name: "baby",
    words: /baby|diaper|infant/i,
    draw: <path d="M9.5 8h5v1.5c1 .8 1.5 1.8 1.5 3V19a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 8 19v-6.5c0-1.2.5-2.2 1.5-3Zm1 0V6.2c0-1 .6-2.7 1.5-2.7s1.5 1.7 1.5 2.7V8M8 14h3m-3 3h3" />,
  },
  {
    name: "fruit",
    words: /fruit|apple|banana|mango|orange|berr/i,
    draw: (
      <>
        <path d="M12 7.6c-2-1.6-6.1-1.2-6.7 2.6-.6 3.9 1.9 9.3 4.6 9.3 1 0 1.3-.5 2.1-.5s1.1.5 2.1.5c2.7 0 5.2-5.4 4.6-9.3-.6-3.8-4.7-4.2-6.7-2.6Z" />
        <path d="M12 7.6c0-1.9.7-3.3 2.4-4.2" />
        <path d="M11.8 6.1C10.2 6 9 5 8.8 3.4c1.6 0 2.8 1.1 3 2.7Z" />
      </>
    ),
  },
  {
    name: "veg",
    words: /veg|green|salad|produce|herb/i,
    draw: (
      <>
        <path d="M15.8 8.2c-1.6-1.6-4-1.2-5.4.4L4.6 18.6c-.5.8.3 1.6 1.1 1.1l10-5.8c1.6-1.4 2-3.8.1-5.7Z" />
        <path d="m15.8 8.2 3.4-3.4M16.7 9.5l3.6-1.1M14.5 7.3l1.1-3.6M9.2 12.4l1.5 1.5M7.3 15.4l1.2 1.2" />
      </>
    ),
  },
  {
    name: "fish",
    words: /fish|seafood|prawn|tuna|meat|chicken/i,
    draw: (
      <>
        <path d="M5 12c2.4-3.3 5.3-5 8.6-5 3.3 0 5.9 2 7.4 5-1.5 3-4.1 5-7.4 5-3.3 0-6.2-1.7-8.6-5Z" />
        <path d="M2.5 8.5 5 12l-2.5 3.5" />
        <circle cx="17" cy="11.2" r=".9" fill="currentColor" stroke="none" />
      </>
    ),
  },
  { name: "egg", words: /egg/i, draw: <path d="M12 3.5c-3.3 0-6 5.2-6 9.3a6 6 0 0 0 12 0c0-4.1-2.7-9.3-6-9.3Z" /> },
  {
    name: "milk",
    words: /milk|dairy|cheese|yog|butter/i,
    draw: <path d="M8 8.5 9.5 4h5L16 8.5V20H8Zm0 0h8M8 12.5h8" />,
  },
  {
    name: "bread",
    words: /bread|bak|biscuit|cake|breakfast/i,
    draw: (
      <path d="M5 10.5c-1.4-.4-2-1.5-2-2.7C3 5.5 6.6 4 12 4s9 1.5 9 3.8c0 1.2-.6 2.3-2 2.7V19a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1Zm4.5 2v4m5-4v4" />
    ),
  },
  {
    name: "grain",
    words: /rice|grain|flour|atta|pulse|da+l|noodle|pasta|pantry|staple|food|oil|spice/i,
    draw: <path d="M8 6.5c-2.6 2-4 5.6-4 8.5 0 3.3 2.8 5 8 5s8-1.7 8-5c0-2.9-1.4-6.5-4-8.5M8.5 4h7l-1.5 2.5h-4ZM12 11v6m-1.7-4.5L12 14l1.7-1.5" />,
  },
  {
    name: "drink",
    words: /drink|juice|tea|coffee|water|beverage|soda/i,
    draw: <path d="M5 8h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5Zm11 1.5h1.5a2.5 2.5 0 0 1 0 5H16M8.5 3.5c-.6.8-.6 1.7 0 2.5M12 3.5c-.6.8-.6 1.7 0 2.5" />,
  },
  {
    name: "clean",
    words: /clean|laundry|detergent|household|kitchen|home/i,
    draw: <path d="M9 9.5h5v2l1.5 2.5V20a1 1 0 0 1-1 1H8.5a1 1 0 0 1-1-1v-6L9 11.5Zm.5 0v-3H15l1.5 1.5M18.5 6.5l1.5-.5m-1.5 2.5 1.5.5" />,
  },
  {
    name: "care",
    words: /beauty|health|care|soap|personal|pet/i,
    draw: <path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14M5 19l8-8" />,
  },
  {
    name: "snack",
    words: /snack|chip|chocolate|sweet|candy|confection/i,
    draw: <path d="M8 12a4 4 0 1 0 8 0 4 4 0 1 0-8 0M8.5 10 4 7.5v9L8.5 14m7-4L20 7.5v9L15.5 14" />,
  },
]

/** The glyph's name for a category name, or null when none fits (the tile then shows the first letter). */
export function glyphFor(name: string): string | null {
  return glyphs.find((g) => g.words.test(name))?.name ?? null
}

/** The drawing (or the first letter) for a category, decorative: the category name is always written beside it. */
export function CategoryGlyph({ name }: { name: string }) {
  const glyph = glyphs.find((g) => g.words.test(name))
  if (!glyph) return <span className="glyph-letter">{name.trim().charAt(0).toUpperCase()}</span>
  return (
    <svg className="glyph" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      {glyph.draw}
    </svg>
  )
}
