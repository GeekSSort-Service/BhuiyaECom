import type { Metadata } from "next"
import type { ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import { SiteFooter } from "@/shop/layout/SiteFooter"
import { SiteHeader } from "@/shop/layout/SiteHeader"
import "./globals.css"

export const metadata: Metadata = {
  title: { default: t("shop.name"), template: `%s · ${t("shop.name")}` },
  description: "Online store",
}

// The header reads the category menu at request time (it is the owner's data, never baked into the build); the pages do the same.
export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SiteHeader />
        <main className="site-main">{children}</main>
        <SiteFooter />
      </body>
    </html>
  )
}
