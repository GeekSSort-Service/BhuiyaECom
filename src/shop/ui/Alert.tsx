// A message box inside the page. Info and success are polite (role="status": read when the screen reader is free); warning
// and error interrupt (role="alert"). The tone is a colour, a drawn icon and (optionally) a title, never colour alone.
// Errors about one field stay next to that field (forms, later); this is for the page or a section.
import type { ReactNode } from "react"
import { cn } from "./cn"
import { Icon, type IconName } from "./Icon"

const tones = {
  info: { box: "border-line bg-card", disc: "bg-brand-tint text-brand-deep", icon: "info", role: "status" },
  success: { box: "border-fresh/30 bg-fresh-tint", disc: "bg-fresh text-white", icon: "check", role: "status" },
  warning: { box: "border-accent bg-accent-soft", disc: "bg-accent text-ink", icon: "warning", role: "alert" },
  error: { box: "border-sale/30 bg-sale-soft", disc: "bg-sale text-white", icon: "alert", role: "alert" },
} as const satisfies Record<string, { box: string; disc: string; icon: IconName; role: "status" | "alert" }>

type Props = {
  tone: keyof typeof tones
  /** A short bold first line; the children are the sentence under it. */
  title?: ReactNode
  children: ReactNode
  /** A button or link to fix it ("Try again"); it sits under the words on a phone, at the end of the row when there is room. */
  action?: ReactNode
  className?: string
}

export function Alert({ tone, title, children, action, className }: Props) {
  const look = tones[tone]
  return (
    <div role={look.role} data-tone={tone} className={cn("alert @container rounded-lg border p-4 text-ink", look.box, className)}>
      <div className="flex flex-col gap-3 @md:flex-row @md:items-center">
        <div className="flex flex-1 items-start gap-3">
          <span className={cn("grid size-9 shrink-0 place-items-center rounded-full forced-colors:border", look.disc)}>
            <Icon name={look.icon} size={20} />
          </span>
          <div className="min-w-0 flex-1 self-center text-[0.9375rem] leading-normal">
            {title ? <p className="font-bold leading-snug">{title}</p> : null}
            <div>{children}</div>
          </div>
        </div>
        {action ? <div className="shrink-0 ps-12 @md:ps-0">{action}</div> : null}
      </div>
    </div>
  )
}
