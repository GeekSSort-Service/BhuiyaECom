// Line icons only checkout and orders need (cash, a pin, a phone, copy, print), drawn in the same hand as src/shop/ui/Icon
// (24 grid, 2 px round strokes, the text colour). Kept here so the shared icon set does not change under other work; move
// them into Icon.tsx when it is next touched. Always decorative: the words beside them say what they mean.
import { cn } from "@/shop/ui/cn"

const paths = {
  cash: ["M3.5 7.5h17a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1Z", "M14.5 12.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM6 10.5v4M18 10.5v4"],
  pin: ["M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z", "M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z"],
  phone: ["M8.5 3.5h7a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 19V5a1.5 1.5 0 0 1 1.5-1.5ZM11 17.5h2"],
  copy: ["M9.5 9.5h9a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z", "M15.5 9.5V5.5a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3"],
  print: ["M7 9.5V4h10v5.5M7 17H5a1.5 1.5 0 0 1-1.5-1.5v-5A1.5 1.5 0 0 1 5 9h14a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 19 17h-2", "M7 14h10v6H7Z"],
  box: ["M4 8 12 4l8 4v8l-8 4-8-4Z", "M4 8l8 4 8-4M12 12v8"],
} as const

export type MarkName = keyof typeof paths

export function Mark({ name, size = 20, className }: { name: MarkName; size?: number; className?: string }) {
  return (
    <svg
      className={cn("shrink-0", className)}
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  )
}
