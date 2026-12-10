import { t } from "@/shop/i18n/t"
import { CategoryGlyph, glyphFor } from "./glyphs"
import type { CategoryTile } from "./types"

const TITLE = "home-tiles-title"
/** Four soft tints in turn, so a row of drawn tiles reads as a market stall, not a row of identical buttons. */
const TONES = 4

/** Round picture tiles with a pill label, a sideways row on a phone. A category with no picture gets a drawing. */
export function CategoryTiles({ categories, title = t("home.tiles.title"), inline = false }: { categories: CategoryTile[]; title?: string; /** Under the hero slides: the title is for screen readers only and the row has no page margin. */ inline?: boolean }) {
  if (categories.length === 0) return null
  return (
    <section className={inline ? "tiles tiles-inline" : "home-section tiles"}>
      <div className={inline ? "sr-only" : "section-head"}>
        <h2 id={TITLE} className="section-title">
          {title}
        </h2>
      </div>
      <ul className="tiles-track" role="list" aria-labelledby={TITLE}>
        {categories.map((c, i) => (
          <li key={c.id}>
            <a className="tile" href={`/category/${c.handle}`}>
              {c.imageUrl ? (
                <span className="tile-art" aria-hidden="true">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.imageUrl} alt="" width={240} height={240} loading="lazy" decoding="async" />
                </span>
              ) : (
                <span className="tile-art" aria-hidden="true" data-tone={i % TONES} data-glyph={glyphFor(c.name) ?? "letter"}>
                  <CategoryGlyph name={c.name} />
                </span>
              )}
              <span className="tile-name">{c.name}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
