// The thin charcoal strip above the header on a wide screen: where the shop delivers, then the help-line, Track order and Help.
// Props only (the page reads the settings); a missing delivery area or phone leaves its slot out. Hidden on a phone, where the
// header and the bottom bar carry these. Links look 36 px tall but keep a 44 px hit area (the Button `sm` trick).
// Contrast: night-text on night 12.89; brand (hover, focus ring) on night 6.14.
import { t } from "@/shop/i18n/t"
import { ShellIcon } from "./ShellIcon"

type Props = {
  /** Where the shopper's orders go ("Port Moresby"), from their chosen area or the shop's settings. */
  deliveryArea?: string | null
  /** The help-line, e.g. { label: "7000 0000", href: "tel:+67570000000" }, only once the owner gives it. */
  phone?: { label: string; href: string } | null
  trackHref?: string
  helpHref?: string
}

const link =
  "relative inline-flex min-h-9 items-center gap-1.5 rounded-sm px-1 font-semibold text-night-text no-underline transition-colors " +
  "duration-120 hover:text-brand focus-visible:outline-brand after:absolute after:inset-x-0 after:-inset-y-1"

export function TopBar({ deliveryArea, phone, trackHref = "/track", helpHref = "/contact" }: Props) {
  return (
    <section aria-label={t("shell.top.label")} className="hidden bg-night text-[0.8125rem] text-night-text md:block">
      <div className="mx-auto flex min-h-9 max-w-(--page-max) items-center justify-between gap-6 px-(--gutter)">
        {deliveryArea ? (
          <p className="flex min-w-0 items-center gap-1.5">
            <ShellIcon name="pin" size={16} className="text-brand" />
            <span className="truncate">
              {t("shell.top.deliverTo")} <strong className="font-bold text-white">{deliveryArea}</strong>
            </span>
          </p>
        ) : (
          <span />
        )}
        <ul role="list" className="flex shrink-0 items-center gap-5">
          {phone ? (
            <li>
              <a href={phone.href} className={link}>
                <ShellIcon name="phone" size={15} className="text-brand" />
                {t("shell.top.call", { phone: phone.label })}
              </a>
            </li>
          ) : null}
          <li>
            <a href={trackHref} className={link}>
              {t("shell.top.track")}
            </a>
          </li>
          <li>
            <a href={helpHref} className={link}>
              {t("shell.top.help")}
            </a>
          </li>
        </ul>
      </div>
    </section>
  )
}
