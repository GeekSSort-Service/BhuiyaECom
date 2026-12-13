// The footer's opening band: three things true of every order today (cash on delivery, guest tracking, the two delivery
// zones: en-info.ts), each a link to the page that explains it. No times, fees or "free" promises: those are the owner's.
import type { ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import { Icon } from "@/shop/ui/Icon"
import { ShellIcon } from "@/shop/shell/ShellIcon"

const promises: { href: string; title: string; text: string; icon: ReactNode }[] = [
  { href: "/help#help-payment", title: t("footer.promise.pay"), text: t("footer.promise.payText"), icon: <ShellIcon name="cash" size={24} /> },
  { href: "/track", title: t("footer.promise.track"), text: t("footer.promise.trackText"), icon: <ShellIcon name="parcel" size={24} /> },
  { href: "/coverage", title: t("footer.promise.deliver"), text: t("footer.promise.deliverText"), icon: <Icon name="truck" size={24} /> },
]

export function FooterPromises() {
  return (
    <nav className="footer-promises" aria-label={t("footer.promise.label", { name: t("shop.name") })}>
      <ul role="list">
        {promises.map((promise) => (
          <li key={promise.href}>
            <a href={promise.href}>
              <span className="footer-promise-icon">{promise.icon}</span>
              <span className="footer-promise-words">
                <span className="footer-promise-title">{promise.title}</span>
                <span className="footer-promise-text">{promise.text}</span>
              </span>
              <Icon name="chevron-right" size={18} className="footer-promise-go" />
            </a>
          </li>
        ))}
      </ul>
    </nav>
  )
}
