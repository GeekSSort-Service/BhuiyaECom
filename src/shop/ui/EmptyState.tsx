// "Nothing here yet": an empty bag, no search results, no orders. A drawing, one line that says what is empty, an optional
// line of help and an optional way on (a Button). Not a live region: the page around it says when results change.
import type { ReactNode } from "react"
import { cn } from "./cn"
import { Icon, type IconName } from "./Icon"

type Props = {
  title: ReactNode
  text?: ReactNode
  action?: ReactNode
  /** An icon in the disc instead of the drawn outline bag (search for "no results", truck for "no orders"). */
  icon?: IconName
  className?: string
}

const disc = "empty-state-art mb-2 grid size-18 place-items-center rounded-full bg-brand-tint text-brand-deep forced-colors:border"

export function EmptyState({ title, text, action, icon, className }: Props) {
  return (
    <div className={cn("flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-line-strong bg-card px-4 py-12 text-center", className)}>
      {icon ? (
        <div className={disc} aria-hidden="true">
          <Icon name={icon} size={32} />
        </div>
      ) : (
        <div className={cn(disc, "bg-(image:--art-bag) bg-size-[58%] bg-center bg-no-repeat")} aria-hidden="true" />
      )}
      <p className="font-display text-lg font-extrabold text-balance text-ink">{title}</p>
      {text ? <p className="max-w-[42ch] text-[0.9375rem] text-pretty text-muted">{text}</p> : null}
      {action ? <div className="mt-3">{action}</div> : null}
    </div>
  )
}
