// A small word on a product ("New", "Top seller", "Most picked"). Each named tone has its own colour and drawn mark, and the
// word says it, so colour is never the only cue. The caller places it (on a card: `className="absolute top-4 end-4"`).
// Contrast: white on fresh 5.13, white on fresh-deep 8.04, ink on honey 10.45, ink on white 17.3.
import type { ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import type { TextKey } from "@/shop/i18n/en"
import { cn } from "./cn"
import { Icon, type IconName } from "./Icon"

const tones = {
  new: { look: "bg-fresh text-white", icon: "leaf", word: "badge.new" },
  "top-seller": { look: "bg-fresh-deep text-white", icon: "star", word: "badge.topSeller" },
  "most-picked": { look: "bg-accent text-ink", icon: "heart", word: "badge.mostPicked" },
} as const satisfies Record<string, { look: string; icon: IconName; word: TextKey }>

type Props =
  | { tone: keyof typeof tones; /** Other words for a named tone (the default is the tone's own word). */ children?: ReactNode; className?: string }
  | { tone: "neutral"; children: ReactNode; className?: string }

const base =
  "badge inline-flex items-center gap-1 rounded-pill border border-transparent px-2 py-0.5 text-[0.6875rem] leading-tight " +
  "font-extrabold tracking-[0.02em] whitespace-nowrap"

export function Badge({ tone, children, className }: Props) {
  if (tone === "neutral") {
    return (
      <span data-tone="neutral" className={cn(base, "border-line-strong bg-card text-ink", className)}>
        {children}
      </span>
    )
  }
  const look = tones[tone]
  return (
    <span data-tone={tone} className={cn(base, "ps-1.5", look.look, className)}>
      <Icon name={look.icon} size={12} />
      {children ?? t(look.word)}
    </span>
  )
}
