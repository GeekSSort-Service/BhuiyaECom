// A grey shape that keeps the room of something still loading, so nothing jumps when it arrives (the `skeleton` guide).
// Hidden from screen readers: the page says "Loading" once (a status line or useAnnounce), not every placeholder.
// The fill is a little ink over whatever surface it sits on; the light sweep runs only when the shopper allows motion, and
// forced colours get a flat GrayText fill.
import { cn } from "./cn"

const bone =
  "bg-ink/8 motion-safe:animate-shimmer motion-safe:bg-linear-110 motion-safe:from-transparent motion-safe:via-card/70 " +
  "motion-safe:to-transparent motion-safe:bg-size-[200%_100%] motion-safe:bg-no-repeat " +
  "forced-colors:bg-none forced-colors:bg-[GrayText] forced-colors:forced-color-adjust-none"

/** Line lengths in turn, so a few lines read as a paragraph. */
const lineWidths = ["w-full", "w-11/12", "w-2/3"] as const

type Props = {
  /** card: a product card (picture, two lines, price, button); line: one line of text; block: a 3:1 banner-shaped area. */
  shape: "card" | "line" | "block"
  /** How many, side by side in whatever list or grid holds them (each is a direct child). */
  count?: number
  className?: string
}

export function Skeleton({ shape, count = 1, className }: Props) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => (
        <Shape key={i} shape={shape} index={i} className={className} />
      ))}
    </>
  )
}

function Shape({ shape, index, className }: { shape: Props["shape"]; index: number; className?: string }) {
  if (shape === "line") {
    return <div aria-hidden="true" data-shape="line" className={cn("skeleton my-[0.3em] h-[0.9em] rounded-pill", bone, lineWidths[index % 3], className)} />
  }
  if (shape === "block") {
    return <div aria-hidden="true" data-shape="block" className={cn("skeleton aspect-[3/1] w-full rounded-xl", bone, className)} />
  }
  return (
    <div aria-hidden="true" data-shape="card" className={cn("skeleton flex flex-col gap-2 rounded-lg border border-line bg-card p-2 pb-3 shadow-card", className)}>
      <div className={cn("aspect-square w-full rounded-md", bone)} />
      <div className="flex flex-col gap-1.5 px-1 pt-0.5">
        <div className={cn("h-3.5 w-11/12 rounded-pill", bone)} />
        <div className={cn("h-3.5 w-3/5 rounded-pill", bone)} />
      </div>
      <div className={cn("mx-1 mt-1 h-5 w-2/5 rounded-pill", bone)} />
      <div className={cn("h-11 w-full rounded-pill", bone)} />
    </div>
  )
}
