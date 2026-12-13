// The way back up: a named <nav> with an ordered list (the `breadcrumbs` guide). Plain brand-deep links (6.9 on the page) with
// a drawn chevron between them (CSS, so it is not read out); the last step is the current page: ink, bold, aria-current.
// A step with no address is plain words. Every link is 44 px tall; the list's negative top margin keeps the trail visually
// tight to the header.
import { t } from "@/shop/i18n/t"
import { cn } from "./cn"

export type Crumb = { label: string; href?: string }

const step =
  "flex items-center not-first:before:ms-1.5 not-first:before:me-2.5 not-first:before:size-1.5 not-first:before:shrink-0 " +
  "not-first:before:rotate-45 not-first:before:border-t-[1.5px] not-first:before:border-e-[1.5px] not-first:before:border-line-strong " +
  "rtl:not-first:before:-rotate-45"
const link =
  "inline-flex min-h-11 items-center font-semibold text-brand-deep no-underline underline-offset-[0.2em] hover:underline " +
  "aria-[current=page]:font-bold aria-[current=page]:text-ink"

type Props = {
  items: Crumb[]
  /** The landmark's name; change it only when a page has two trails. */
  label?: string
  className?: string
}

export function Breadcrumb({ items, label = t("nav.trail"), className }: Props) {
  if (items.length === 0) return null
  const last = items.length - 1
  return (
    <nav aria-label={label} className={className}>
      <ol role="list" className="-mt-2.5 mb-1 flex flex-wrap items-center text-[0.8125rem]">
        {items.map((item, i) => {
          const current = i === last ? "page" : undefined
          return (
            // a label can repeat (two categories of one name); its place in the trail cannot
            <li key={`${i}-${item.label}`} className={step}>
              {item.href ? (
                <a href={item.href} aria-current={current} className={link}>
                  {item.label}
                </a>
              ) : (
                <span aria-current={current} className={cn("inline-flex min-h-11 items-center", current ? "font-bold text-ink" : "text-muted")}>
                  {item.label}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
