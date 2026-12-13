"use client"
// The offer row under the search: pills that scroll sideways (a thumb swipe on a phone). Its own <nav>, apart from the category
// menu. A client island only to mark the page the shopper is on (aria-current), which the server layout cannot know; the pill
// marked so is filled and its icon becomes a tick (not colour alone, the `navbar` guide).
import { usePathname } from "next/navigation"
import { t } from "@/shop/i18n/t"
import { Icon } from "@/shop/ui/Icon"
import { isCurrentOffer, type OfferLink } from "./offers"

export function OfferLinks({ links }: { links: OfferLink[] }) {
  const pathname = usePathname() ?? ""
  if (links.length === 0) return null
  return (
    <nav className="offer-nav" aria-label={t("offers.nav")}>
      <ul className="offer-chips" role="list">
        {links.map((link) => {
          const current = isCurrentOffer(link.href, pathname)
          const icon = current ? "check" : link.icon
          return (
            <li key={link.href}>
              <a href={link.href} aria-current={current ? "page" : undefined}>
                {icon ? <Icon name={icon} size={16} /> : null}
                {link.label}
              </a>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
