// One numbered part of the checkout (Contact, Delivery address, ...): a white card named by its h2. The number is drawn for
// the eye (a tangerine disc with ink words, 6.35:1) and hidden from screen readers, which get the heading list instead.
import { useId, type ReactNode } from "react"
import { cn } from "@/shop/ui/cn"

type Props = { step: number; title: string; hint?: ReactNode; children: ReactNode; className?: string }

export function CheckoutSection({ step, title, hint, children, className }: Props) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={cn("rounded-xl border border-line bg-card p-5 shadow-card sm:p-6", className)}>
      <h2 id={id} className="flex items-center gap-3 font-display text-xl font-extrabold text-ink">
        <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-base text-ink tabular-nums forced-colors:border">
          {step}
        </span>
        {title}
      </h2>
      {hint ? <p className="mt-1.5 ps-11 text-[0.9375rem] text-muted">{hint}</p> : null}
      <div className="mt-5">{children}</div>
    </section>
  )
}
