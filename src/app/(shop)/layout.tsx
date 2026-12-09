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

// No cookies or headers are read here: the shell must stay static. Anything that depends on the visitor is a page or an island.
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
