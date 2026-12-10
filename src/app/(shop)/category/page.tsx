import type { Metadata } from "next"
import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { listCategories } from "@/shop/catalogue/categories"
import { t } from "@/shop/i18n/t"
import { PageTitle } from "@/shop/layout/PageTitle"

export const metadata: Metadata = { title: t("footer.categories") }

// Every category with its sub-categories: the page the footer's "All categories" opens. Read fresh (the owner's data).
export default async function CategoriesPage() {
  await connection()
  const categories = await listCategories({ clientIp: await shopperAddress() })
  return (
    <>
      <PageTitle>{t("footer.categories")}</PageTitle>
      {categories.length === 0 ? (
        <p className="empty">{t("category.none")}</p>
      ) : (
        <ul role="list" className="all-categories">
          {categories.map((category) => (
            <li key={category.id}>
              <a className="all-categories-name" href={`/category/${category.handle}`}>
                {category.name}
              </a>
              {category.children.length > 0 ? (
                <ul role="list" aria-label={t("category.sub")}>
                  {category.children.map((child) => (
                    <li key={child.id}>
                      <a href={`/category/${child.handle}`}>{child.name}</a>
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
