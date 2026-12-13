import type { CategoryNode } from "@/shop/catalogue/categories"
import { t } from "@/shop/i18n/t"
import { CategoryMegaMenu } from "@/shop/shell/CategoryMegaMenu"
import type { OfferLink } from "./offers"
import { OfferLinks } from "./OfferLinks"

const href = (c: { handle: string }) => `/category/${c.handle}`

/**
 * The bar under the search: "Shop by category", then the offer row (OfferLinks). The departments are only in the menu behind the
 * button (and the home page's side menu), never repeated in the row: the row is for offers, as on shwapno.com.
 * The `navbar` guide: one real <nav> for the categories; a button controls a native popover list placed right after it (light
 * dismiss, Esc and focus return come from the browser). These are links, not commands, so they stay in the tab order and carry
 * no menu roles. From 64rem the tabbed CategoryMegaMenu (one department's sub-categories at a time) replaces that button: 12
 * departments and their 70-odd sub-categories in one panel were too long to read.
 */
export function CategoryBar({ categories, links }: { categories: CategoryNode[]; links: OfferLink[] }) {
  if (categories.length === 0 && links.length === 0) return null
  return (
    <div className="category-bar">
      {categories.length > 0 ? (
        <nav className="category-nav" aria-label={t("categories.nav")}>
          <CategoryMegaMenu categories={categories} id="category-mega" className="shrink-0" />
          <button className="category-button" type="button" popoverTarget="category-menu" aria-controls="category-menu">
            <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            <span>{t("categories.button")}</span>
            <svg className="category-chevron" aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          <ul id="category-menu" className="category-panel" popover="auto" role="list">
            {categories.map((c) => (
              <li key={c.id}>
                <a className="category-top" href={href(c)}>
                  {c.name}
                </a>
                {c.children.length > 0 && (
                  <ul role="list">
                    {c.children.map((child) => (
                      <li key={child.id}>
                        <a href={href(child)}>{child.name}</a>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <OfferLinks links={links} />
    </div>
  )
}
