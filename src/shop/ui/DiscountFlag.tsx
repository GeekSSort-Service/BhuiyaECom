// The sale-red pennant that hangs from the top edge of a product picture ("K5 / OFF"). The caller formats the words (money
// and language are not this file's job) and places it (on a card: `className="absolute top-2 start-4"`). Each word gets its
// own line. White on sale red is 6.04. Forced colours drop the fill and the notch, so it becomes a bordered box.
import { cn } from "./cn"

export function DiscountFlag({ text, className, "aria-hidden": hidden }: { text: string; className?: string; "aria-hidden"?: boolean }) {
  return (
    <span
      aria-hidden={hidden || undefined}
      className={cn(
        "discount-flag inline-grid w-min min-w-11 place-items-center bg-sale px-1.5 pt-1.5 pb-2.5 text-center text-[0.6875rem]",
        "leading-[1.1] font-extrabold text-white uppercase [clip-path:polygon(0_0,100%_0,100%_100%,50%_calc(100%-0.3125rem),0_100%)]",
        "forced-colors:border forced-colors:pb-1.5 forced-colors:[clip-path:none]",
        className,
      )}
    >
      {text}
    </span>
  )
}
