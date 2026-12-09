import type { Metadata, Viewport } from "next"
import type { ReactNode } from "react"

// The admin is its own root layout: its stylesheet (src/admin/style.css, loaded by AdminRoot) never reaches the storefront.
export const metadata: Metadata = {
  title: "Shop admin",
  robots: { index: false, follow: false },
  manifest: "/admin/manifest.webmanifest",
  icons: { icon: "/admin/icons/icon.svg", apple: "/admin/icons/apple-touch-icon.png" },
  appleWebApp: { capable: true },
}

export const viewport: Viewport = { themeColor: "#5442e0" }

// Runs before anything is drawn: the light or dark choice, the shop's colour, name and language from the last visit.
const BEFORE_PAINT = `
try {
  var theme = localStorage.getItem("shop-admin-theme")
  if (theme === "light" || theme === "dark") document.documentElement.setAttribute("data-theme", theme)
} catch (e) {}
try {
  var props = JSON.parse(localStorage.getItem("shop-admin-colour") || "[]")
  for (var i = 0; i < props.length; i++) if (/^--acc[-\\w]*$/.test(props[i][0])) document.documentElement.style.setProperty(props[i][0], props[i][1])
} catch (e) {}
try {
  var shop = localStorage.getItem("shop-admin-shop-name")
  if (shop) document.title = shop
} catch (e) {}
try {
  if (localStorage.getItem("shop-admin-lang") === "bn") document.documentElement.lang = "bn"
} catch (e) {}
`

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: BEFORE_PAINT }} />
      </head>
      <body>{children}</body>
    </html>
  )
}
