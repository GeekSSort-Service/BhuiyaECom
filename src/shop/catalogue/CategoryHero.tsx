// The top of a category page (a department or a sub-category): the way back, the page's one h1, how many products, a large
// decorative picture, and the department's sub-categories as chips (on a sub-category: its siblings, the current one marked).
// The tint follows the department (data-tone, styles/category-hero.css), so a sub-category looks like its department.
// Server-safe; every size is fixed in CSS, so nothing moves when it loads (CLS).
import { glyphFor } from "@/shop/home/glyphs"
import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"
import { Breadcrumb } from "@/shop/ui/Breadcrumb"
import { ChipLink } from "@/shop/ui/Chip"
import { CategoryArt } from "./CategoryArt"

type Link = { id: string; name: string; handle: string }
/** What the hero needs of a category (CategoryPlace in ./categories has it); `parent` is the department of a sub-category. */
export type HeroCategory = { name: string; handle: string; imageUrl?: string | null; children: Link[]; parent: { name: string; handle: string; children: Link[] } | null }

const href = (handle: string) => `/category/${encodeURIComponent(handle)}`

/** "12 products" / "1 product"; null when there are none or the number is not known. */
const countText = (n: number | undefined): string | null => (!n || n < 1 ? null : n === 1 ? t("category.countOne") : t("category.count", { n }))

export function CategoryHero({ category, count }: { category: HeroCategory; /** Products listed, when known. */ count?: number }) {
  const department = category.parent ?? category
  const chips = category.parent ? category.parent.children : category.children
  const counted = countText(count)
  const trail = [
    { label: t("nav.home"), href: "/" },
    ...(category.parent ? [{ label: category.parent.name, href: href(category.parent.handle) }] : []),
    { label: category.name, href: href(category.handle) },
  ]
  return (
    <header className="cat-hero" data-tone={glyphFor(department.name) ?? "plain"}>
      <Breadcrumb items={trail} className="cat-hero-trail" />
      <div className="cat-hero-text">
        <PageTitle>{category.name}</PageTitle>
        {counted ? <p className="cat-hero-count">{counted}</p> : null}
      </div>
      <CategoryArt department={department.name} imageUrl={category.imageUrl} />
      {chips.length > 0 ? (
        <nav className="cat-hero-chips" aria-label={t("category.sub")}>
          <ul role="list">
            <li>
              <ChipLink href={href(department.handle)} current={!category.parent}>
                {t("category.all")}
              </ChipLink>
            </li>
            {chips.map((c) => (
              <li key={c.id}>
                <ChipLink href={href(c.handle)} current={c.handle === category.handle}>
                  {c.name}
                </ChipLink>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </header>
  )
}
