import { connection } from "next/server"
import { shopperAddress } from "@/shop/api/address"
import { listCategories, type CategoryNode } from "@/shop/catalogue/categories"
import { BagButton } from "@/shop/bag/BagButton"
import { t } from "@/shop/i18n/t"
import { BrandMark } from "./BrandMark"
import { CategoryBar } from "./CategoryBar"
import { offerLinks } from "./offers"
import { onOffer } from "./onOffer"
import { SearchForm } from "./SearchForm"

/** The menu is a convenience: when it cannot be read the shop still works (brand, search, every page), so the failure is logged, not shown. */
async function categoriesOrNone(): Promise<CategoryNode[]> {
  try {
    return await listCategories({ clientIp: await shopperAddress() })
  } catch (error) {
    console.error("shop: categories could not be read", error)
    return []
  }
}

export async function SiteHeader() {
  await connection()
  const [categories, offers] = await Promise.all([categoriesOrNone(), onOffer()])
  return (
    <header className="site-header">
      <div className="site-header-bar">
        <a className="brand" href="/">
          <BrandMark />
          <span className="brand-name">{t("shop.name")}</span>
        </a>
        <SearchForm />
        <BagButton />
      </div>
      <CategoryBar categories={categories} links={offerLinks(offers)} />
    </header>
  )
}
