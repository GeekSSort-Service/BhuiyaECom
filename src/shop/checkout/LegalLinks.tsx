// "Before you order, read our Terms and conditions and Privacy policy." beside the place-order button, naming only the pages the
// owner has published (pages/legal.ts); nothing at all when neither is. Server-safe, props only.
import { t } from "@/shop/i18n/t"
import type { LegalSlug } from "@/shop/pages/legal"
import { cn } from "@/shop/ui/cn"

const LINKED = [
  ["terms", "footer.legal.terms"],
  ["privacy", "footer.legal.privacy"],
] as const

export function LegalLinks({ published, className }: { published: LegalSlug[]; className?: string }) {
  const links = LINKED.filter(([slug]) => published.includes(slug))
  if (links.length === 0) return null
  return (
    <p className={cn("text-center text-sm text-muted text-pretty", className)}>
      {t("checkout.legal.read")}{" "}
      {links.map(([slug, key], i) => (
        <span key={slug}>
          {i > 0 ? ` ${t("checkout.legal.and")} ` : null}
          <a href={`/pages/${slug}`} className="font-semibold text-brand-deep underline underline-offset-2">
            {t(key)}
          </a>
        </span>
      ))}
      .
    </p>
  )
}
