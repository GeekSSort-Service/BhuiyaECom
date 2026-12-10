// Line icons the shell needs that src/shop/ui/Icon.tsx does not have yet, drawn in the same hand (24x24 grid, 2 px round
// strokes, currentColor). Always decorative: the words beside an icon, or its control's name, say what it means.
// When Icon.tsx is next touched, these move there so the shop has one icon file (RULES 5, structure 5).
import { cn } from "@/shop/ui/cn"

const paths = {
  home: ["M4 10.5 12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1Z"],
  grid: ["M4.5 4.5h6v6h-6ZM13.5 4.5h6v6h-6ZM4.5 13.5h6v6h-6ZM13.5 13.5h6v6h-6Z"],
  user: ["M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4.5 20c.8-3.6 3.8-6 7.5-6s6.7 2.4 7.5 6"],
  pin: ["M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z", "M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z"],
  phone: ["M6.6 3.5h2.6l1.4 4-2 1.3a11 11 0 0 0 6.6 6.6l1.3-2 4 1.4v2.6a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.6 5.7a2 2 0 0 1 2-2.2Z"],
  chat: ["M20 11.5a7.5 7.5 0 0 1-11 6.6L4.5 19.5l1.4-4.2A7.5 7.5 0 1 1 20 11.5Z", "M8.75 11.5h.01M12 11.5h.01M15.25 11.5h.01"],
  "arrow-up": ["M12 19.5v-15M6 10.5l6-6 6 6"],
  menu: ["M4 6.5h16M4 12h16M4 17.5h16"],
  expand: ["M14.5 4.5h5v5M9.5 19.5h-5v-5M19.5 4.5 13.5 10.5M4.5 19.5l6-6"],
  device: ["M7.5 3.5h9a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1ZM11 17.5h2"],
  cash: ["M3 7h18v10H3Z", "M14.5 12a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0ZM6 10v4M18 10v4"],
  mail: ["M3.5 6h17v12h-17Z", "m4 7 8 6 8-6"],
  clock: ["M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0Z", "M12 7.5V12l3 2"],
  parcel: ["M12 3.5 19.5 7.5v9L12 20.5l-7.5-4v-9Z", "M4.5 7.5 12 11.5l7.5-4M12 11.5v9"],
  "arrow-out": ["M7.5 16.5l9-9M9 7.5h7.5V15"],
} as const

export type ShellIconName = keyof typeof paths

export function ShellIcon({ name, size = 20, className }: { name: ShellIconName; size?: number; className?: string }) {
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
