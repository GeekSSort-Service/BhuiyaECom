import type { Metadata } from "next"
import type { ReactNode } from "react"
import "../(shop)/globals.css"

// The tools for people who build the shop: its own root layout, with the shop's stylesheet so components look as they do on the shop.
export const metadata: Metadata = { title: "Design tools", robots: { index: false, follow: false } }

export default function DesignLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
