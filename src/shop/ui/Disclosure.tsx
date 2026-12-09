// Show and hide a block of text (FAQ answers, product details, footer groups on a phone): native <details>/<summary>, so it
// needs no script, the keyboard works (Enter/Space on the summary), and find-in-page opens a closed one (the accordion guide).
// No heading inside the summary (some screen readers drop it). The chevron sits before the words (easy to scan, and seen by
// screen magnifier users), points to the end when closed and down when open, and turns only under motion-safe. Stack several
// with a gap; give them the same `name` only if one-at-a-time is really needed (the guide advises against it).
import type { ReactNode } from "react"
import { cn } from "./cn"
import { Icon } from "./Icon"

type Props = {
  /** The always-visible line (a question, "Ingredients"). Plain words, no heading. */
  summary: ReactNode
  children: ReactNode
  defaultOpen?: boolean
  /** Same name on several = only one open at a time. */
  name?: string
  className?: string
}

export function Disclosure({ summary, children, defaultOpen, name, className }: Props) {
  return (
    <details
      open={defaultOpen}
      name={name}
      className={cn(
        "group rounded-lg border border-line bg-card text-ink shadow-card transition-[border-color] duration-120 open:border-brand-tint-strong forced-colors:border-[CanvasText]",
        className,
      )}
    >
      <summary className="flex cursor-pointer list-none items-start gap-3 rounded-lg px-4 py-3.5 text-[0.9375rem] font-bold leading-snug select-none hover:text-brand-deep [&::-webkit-details-marker]:hidden">
        <span className="-my-1 grid size-7 shrink-0 place-items-center rounded-full bg-brand-tint text-brand-deep transition-[rotate,background-color] duration-180 ease-out-soft -rotate-90 group-open:rotate-0 group-hover:bg-brand-tint-strong rtl:rotate-90 rtl:group-open:rotate-0 motion-reduce:transition-none forced-colors:border">
          <Icon name="chevron-down" size={18} />
        </span>
        <span className="min-w-0 flex-1">{summary}</span>
      </summary>
      <div className="px-4 pb-4 ps-14 text-[0.9375rem] leading-relaxed text-ink">{children}</div>
    </details>
  )
}
