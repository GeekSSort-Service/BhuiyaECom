// Small badges for the footer, in words: the ways to pay and the shop's apps. No payment or store logos (they are other
// businesses' marks, RULES 3.12): "Cash on delivery" and "Get it on Google Play" as text. Props only; nothing without data.
// Made for the charcoal footer (`night`): white chips with ink words (17.3), outlined night-text app badges (12.89).
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { ShellIcon } from "./ShellIcon"

export function PaymentBadges({ methods, className }: { methods: string[]; className?: string }) {
  if (methods.length === 0) return null
  return (
    <ul role="list" aria-label={t("shell.pay.label")} className={cn("flex flex-wrap gap-2", className)}>
      {methods.map((method) => (
        <li key={method} className="inline-flex min-h-7 items-center rounded-pill border border-transparent bg-card px-3 text-xs font-bold text-ink forced-colors:border-[CanvasText]">
          {method}
        </li>
      ))}
    </ul>
  )
}

export type AppLink = { store: string; href: string }

export function AppBadges({ apps, className }: { apps: AppLink[]; className?: string }) {
  if (apps.length === 0) return null
  return (
    <ul role="list" aria-label={t("shell.apps.label")} className={cn("flex flex-wrap gap-2", className)}>
      {apps.map((app) => (
        <li key={app.href}>
          <a
            href={app.href}
            className="flex min-h-12 items-center gap-2.5 rounded-lg border border-night-text/45 px-3 text-night-text no-underline transition-colors duration-120 hover:border-brand hover:text-white focus-visible:outline-brand"
          >
            <ShellIcon name="device" size={22} className="text-brand" />
            <span className="leading-tight">
              <span className="block text-[0.6875rem]">{t("shell.apps.on")}</span>{" "}
              <span className="block text-[0.9375rem] font-bold text-white">{app.store}</span>
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}
