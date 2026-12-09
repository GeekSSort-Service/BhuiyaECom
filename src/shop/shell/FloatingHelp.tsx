// A floating help link at the bottom end (WhatsApp, a phone call, the contact page), above the phone's bottom bar
// (--fab-bottom). An espresso pill like the bag bar: an icon on a phone (56 px), icon and words from 48rem. A chat link opens
// a new tab and says so. Nothing until the owner gives a channel (never invent a number).
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { ShellIcon } from "./ShellIcon"

type Props = { href: string | null | undefined; label?: string; className?: string }

export function FloatingHelp({ href, label = t("shell.help.label"), className }: Props) {
  if (!href) return null
  const outside = /^https?:\/\//.test(href)
  return (
    <a
      href={href}
      target={outside ? "_blank" : undefined}
      rel={outside ? "noopener noreferrer" : undefined}
      className={cn(
        "fixed end-4 bottom-(--fab-bottom) z-20 inline-flex min-h-14 min-w-14 items-center justify-center gap-2 rounded-pill border border-transparent bg-ink px-4 text-[0.9375rem] font-bold text-white no-underline shadow-overlay",
        "touch-manipulation transition-[background-color,scale] duration-120 hover:bg-night motion-safe:active:scale-95 md:end-6 md:ps-4 md:pe-5 forced-colors:border-[ButtonText]",
        className,
      )}
    >
      <ShellIcon name={href.startsWith("tel:") ? "phone" : "chat"} size={24} className="text-brand" />
      <span className="sr-only md:not-sr-only">{label}</span>
      {outside ? (
        <>
          {" "}
          <span className="sr-only">{t("shell.newTab")}</span>
        </>
      ) : null}
    </a>
  )
}
