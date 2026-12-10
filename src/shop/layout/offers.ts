// The row under the search: the shop's offer pages and the owner's collections, as pills (the layout idea from shwapno.com: the
// departments live in the category menu, this row holds offers). Only pages with something real behind them: Popular appears once
// the server ranks sales, Value packs once a pack is on offer, a collection once the owner puts it in the menu. Pure; the reads
// are in onOffer.ts.
import { t } from "@/shop/i18n/t"
import type { IconName } from "@/shop/ui/Icon"

export type MenuCollection = { title: string; handle: string }
export type OnOffer = { popular: boolean; packs: boolean; collections: MenuCollection[] }
export type OfferLink = { href: string; label: string; icon?: IconName }

export function offerLinks(on: OnOffer): OfferLink[] {
  return [
    { href: "/deals", label: t("deals.title"), icon: "tag" as const },
    { href: "/new", label: t("new.title"), icon: "sparkle" as const },
    on.popular ? { href: "/popular", label: t("popular.title"), icon: "flame" as const } : null,
    on.packs ? { href: "/packs", label: t("packs.title"), icon: "box" as const } : null,
    ...on.collections.map((c) => ({ href: `/collections/${encodeURIComponent(c.handle)}`, label: c.title })),
  ].filter((link) => link !== null)
}

/** The shopper is on this offer's page (a trailing slash aside); `/new` is not current on `/newsletter`. */
export function isCurrentOffer(href: string, pathname: string): boolean {
  return pathname.replace(/\/+$/, "") === href
}
