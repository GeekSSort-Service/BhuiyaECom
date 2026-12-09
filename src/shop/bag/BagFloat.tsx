"use client"
// The bag tab at the right edge of a wide screen (bag-float.css shows it from 64rem; phones get BagBar). Tangerine top with ink
// words, night bottom with the total in tangerine (6.14). A link to the bag page that opens the drawer (useBagOpener). Not a
// live region: the announcer speaks changes. Named with aria-label: Chrome adds a space before an sr-only span ("1 item , K5"). An empty bag shows nothing.
import { t } from "@/shop/i18n/t"
import { Icon } from "@/shop/ui/Icon"
import { BAG_PAGE, useBagOpener } from "./opener"

export function BagFloat() {
  const { count, countText, totalText, onBagPage, onClick } = useBagOpener()
  if (count <= 0 || onBagPage) return null
  return (
    <a className="bag-float" href={BAG_PAGE} onClick={onClick} aria-haspopup="dialog" aria-label={`${t("bag.view")}, ${countText}, ${totalText}`}>
      <span className="bag-float-top">
        <Icon name="bag" size={24} />
        <span key={count} className="motion-safe:animate-bump">
          {countText}
        </span>
      </span>{" "}
      <span className="bag-float-total">{totalText}</span>
    </a>
  )
}
