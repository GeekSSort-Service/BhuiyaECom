// The shop's line icons: one 24x24 grid, 2 px round strokes in the text colour (the same hand as the search and bag icons).
// Our own inline SVG, so no icon package and no request; this file is the one place to swap them (RULES 5, structure 5).
// Always decorative: the word beside an icon, or the button's label, says what it means.
import { cn } from "./cn"

const paths = {
  plus: ["M12 5v14M5 12h14"],
  minus: ["M5 12h14"],
  close: ["M6.5 6.5l11 11M17.5 6.5l-11 11"],
  check: ["m5 12.5 4.5 4.5L19 7.5"],
  "chevron-right": ["m9.5 6 6 6-6 6"],
  "chevron-left": ["m14.5 6-6 6 6 6"],
  "chevron-down": ["m6 9.5 6 6 6-6"],
  bag: ["M5 8.5h14l-1.2 10.6a2 2 0 0 1-2 1.9H8.2a2 2 0 0 1-2-1.9ZM9 8.5V7a3 3 0 0 1 6 0v1.5"],
  search: ["M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM20 20l-3.5-3.5"],
  trash: ["M4.5 7h15M9.5 7V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5V7M6.5 7l.8 11.2a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8L17.5 7M10 11v5M14 11v5"],
  alert: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7.5v5.25M12 16.25v.01"],
  warning: ["M10.3 4.3 2.9 17.1a2 2 0 0 0 1.7 2.9h14.8a2 2 0 0 0 1.7-2.9L13.7 4.3a2 2 0 0 0-3.4 0ZM12 9.5v4M12 16.75v.01"],
  info: ["M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5.5M12 7.75v.01"],
  truck: ["M2.5 16.5v-10a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v10M13.5 9h3.6l3.4 4v3.5h-1.6M9.2 16.5h5.6M2.5 16.5h1", "M9 17.5a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0ZM19 17.5a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z"],
  leaf: ["M5.5 18.5C4.8 10.8 9.5 5.6 19.5 4.5c.6 9.8-4.6 15-12.6 14.4M5.5 18.5c2.4-3.9 5.4-6.5 8.9-8.4"],
  star: ["m12 3.8 2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.7-5 2.7.9-5.6-4-3.9 5.6-.8Z"],
  tag: ["M3.5 12.6V4.5a1 1 0 0 1 1-1h8.1a1 1 0 0 1 .7.3l7.2 7.2a1 1 0 0 1 0 1.4l-8.1 8.1a1 1 0 0 1-1.4 0l-7.2-7.2a1 1 0 0 1-.3-.7ZM8.5 8.5v.01"],
  sparkle: ["M12 3.5 13.9 10.1 20.5 12l-6.6 1.9L12 20.5l-1.9-6.6L3.5 12l6.6-1.9Z", "M19 3.5v3M17.5 5h3"],
  flame: ["M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.9 3.2-5.9 3.9-10.3 2.7 1.6 4.5 4.3 4.6 7.2 1-.6 1.6-1.7 1.8-2.9 1.6 1.5 2.7 3.6 2.7 6 0 3.6-2.6 6.2-6.5 6.2ZM12 21c-1.5 0-2.6-1.1-2.6-2.6 0-1.7 1.4-2.5 2.6-4.1 1.2 1.6 2.6 2.4 2.6 4.1 0 1.5-1.1 2.6-2.6 2.6Z"],
  box: ["M3.5 7.5 12 3.5l8.5 4v9L12 20.5l-8.5-4Z", "M3.5 7.5 12 11.5l8.5-4M12 11.5v9M7.8 5.5l8.4 4"],
  heart: ["M12 19.5s-7.5-4.4-7.5-10A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.3c0 5.6-7.5 10-7.5 10Z"],
} as const

export type IconName = keyof typeof paths
/** The raw path data, for a drawing that needs a filled shape (the rating stars). */
export const iconPaths: Readonly<Record<IconName, readonly string[]>> = paths
export const iconNames = Object.keys(paths) as IconName[]

/** A decorative line icon, `size` px square (default 20). Colour it with the parent's `color`. */
export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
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
