"use client"
// "Back to top" inside the footer, not a floating button: on a phone's product page the sticky buy bar owns the bottom edge.
// Without JavaScript "#top" still scrolls to the top (HTML's special fragment); with it, the press scrolls (calmly when motion
// is reduced) and moves the focus to the page's start, like the skip link, so the keyboard does not stay at the foot.
import { t } from "@/shop/i18n/t"
import { ShellIcon } from "@/shop/shell/ShellIcon"
import { scrollToTop } from "@/shop/shell/BackToTop"

export function FooterToTop() {
  return (
    <a
      className="footer-top"
      href="#top"
      onClick={(event) => {
        event.preventDefault()
        scrollToTop()
      }}
    >
      <ShellIcon name="arrow-up" size={18} />
      {t("footer.toTop")}
    </a>
  )
}
