import type { ReactNode } from "react"
import { t } from "@/shop/i18n/t"

export type TrustItem = { title: string; text: string; /** A decorative inline SVG (aria-hidden). */ icon: ReactNode }

const Icon = ({ d }: { d: string }) => (
  <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d={d} />
  </svg>
)

/** The shop's four promises. The wording waits for the owner's approval (en.ts): no times, numbers or guarantees. */
export function trustItems(): TrustItem[] {
  return [
    // a leaf with a tick
    { title: t("home.trust.fresh.title"), text: t("home.trust.fresh.text"), icon: <Icon d="M5 20c0-9 5.5-14.5 15-15 0 9.5-5.5 15-15 15Zm0 0 6-6m-1.5-1.5 2 2 4-4.5" /> },
    // a delivery van
    { title: t("home.trust.delivery.title"), text: t("home.trust.delivery.text"), icon: <Icon d="M3 6.5h11v9.5H3Zm11 3.5h3.5l3 3v3H14M6.5 19a1.8 1.8 0 1 0 0-.1M17 19a1.8 1.8 0 1 0 0-.1" /> },
    // a banknote
    { title: t("home.trust.cod.title"), text: t("home.trust.cod.text"), icon: <Icon d="M3 7h18v10H3Zm9 2.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M6 10v4m12-4v4" /> },
    // a speech bubble
    { title: t("home.trust.help.title"), text: t("home.trust.help.text"), icon: <Icon d="M4 5.5h16v10H10l-4 3.5v-3.5H4ZM8 9.5h8M8 12.5h5" /> },
  ]
}

/** Four cards in a row (two by two on a phone). */
export function TrustStrip({ items }: { items: TrustItem[] }) {
  if (items.length === 0) return null
  return (
    <ul className="home-section trust" role="list" aria-label={t("home.trust.label")}>
      {items.map((item) => (
        <li key={item.title} className="trust-item">
          <span className="trust-icon" aria-hidden="true">
            {item.icon}
          </span>
          <p>
            <strong>{item.title}</strong>
            <span>{item.text}</span>
          </p>
        </li>
      ))}
    </ul>
  )
}
