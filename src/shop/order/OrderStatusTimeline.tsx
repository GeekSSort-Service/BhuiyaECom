// Where an order is: an ordered list of steps, the latest done one marked aria-current="step". Each state is a shape and words,
// not only a colour: done = a tangerine disc with a tick (and "Done" for screen readers), now = the same with a halo and a "Now"
// pill, not yet = an empty ring and "Not yet", cancelled = a red disc with a cross and the word. Up and down on a phone (reads
// well at 390 px), across once the box is 42rem wide (container query). Times in the shop's zone (time.ts). Server-safe.
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { Icon } from "@/shop/ui/Icon"
import { formatWhen } from "./time"
import type { TimelineStep } from "./types"

type Props = {
  steps: TimelineStep[]
  /** Cancelled: the done steps, then "Cancelled" as the last and current step. */
  cancelled?: boolean
  cancelledAt?: string | null
  timeZone: string
  className?: string
}

type Row = TimelineStep & { state: "done" | "now" | "next" | "cancelled" }

function rows(steps: TimelineStep[], cancelled: boolean, cancelledAt: string | null): Row[] {
  const done = steps.filter((s) => s.done)
  if (cancelled) return [...done.map((s) => ({ ...s, state: "done" as const })), { key: "cancelled", label: t("order.step.cancelled"), at: cancelledAt, done: true, state: "cancelled" }]
  const current = done.at(-1)
  return steps.map((s) => ({ ...s, state: s === current ? "now" : s.done ? "done" : "next" }))
}

const disc = {
  done: "bg-brand text-ink",
  now: "bg-brand text-ink ring-4 ring-brand-tint-strong",
  next: "border-2 border-line-strong bg-card text-line-strong",
  cancelled: "bg-sale text-white ring-4 ring-sale-soft",
} as const

const said = { done: "order.step.done", now: "order.step.current", next: "order.step.next", cancelled: "order.step.cancelled" } as const

export function OrderStatusTimeline({ steps, cancelled = false, cancelledAt = null, timeZone, className }: Props) {
  const list = rows(steps, cancelled, cancelledAt)
  return (
    <div className={cn("@container", className)}>
      <ol aria-label={t("order.timeline")} className="grid @2xl:auto-cols-fr @2xl:grid-flow-col">
        {list.map((row) => (
          <li
            key={row.key}
            aria-current={row.state === "now" || row.state === "cancelled" ? "step" : undefined}
            data-state={row.state}
            className={cn(
              "relative flex gap-3.5 pb-6 last:pb-0 @2xl:flex-col @2xl:items-center @2xl:pb-0 @2xl:text-center",
              // the line to the next step: down on a phone, across on a wide box; tangerine once this step is done
              "before:absolute before:start-[0.9375rem] before:top-9 before:bottom-1 before:w-0.5 before:rounded-full last:before:hidden",
              "@2xl:before:start-[calc(50%+1.5rem)] @2xl:before:top-[0.9375rem] @2xl:before:bottom-auto @2xl:before:h-0.5 @2xl:before:w-[calc(100%-3rem)]",
              row.state === "done" ? "before:bg-brand" : "before:bg-line",
            )}
          >
            <span aria-hidden="true" className={cn("relative grid size-8 shrink-0 place-items-center rounded-full forced-colors:border", disc[row.state])}>
              {row.state === "next" ? <span className="size-2 rounded-full bg-current" /> : <Icon name={row.state === "cancelled" ? "close" : "check"} size={18} />}
            </span>
            <span className="grid gap-0.5 pt-1 @2xl:pt-0">
              <span data-label className={cn("leading-snug", row.state === "next" ? "font-semibold text-muted" : "font-bold text-ink")}>
                {row.label}
              </span>
              {row.state === "now" ? (
                <span className="w-fit rounded-pill bg-brand-tint px-2 py-px text-xs font-bold text-brand-deep @2xl:mx-auto">{t(said.now)}</span>
              ) : row.state === "cancelled" ? null : (
                <span className={cn("text-sm", row.state === "next" ? "text-muted" : "sr-only")}>{t(said[row.state])}</span>
              )}
              {row.at ? (
                <time dateTime={row.at} className="text-sm text-muted tabular-nums">
                  {formatWhen(row.at, timeZone)}
                </time>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}
