// A product picture, and the one place that decides <img> versus next/image. A plain <img> on purpose, an exception to
// RULES 5 ("images through next/image"): the API gives absolute picture addresses on a host that differs per environment
// (dev, staging, the VPS), and next/image would need each host listed in next.config ahead of time. Revisit when the owner's
// real pictures have a fixed host (then switch here, and every card, gallery and bag line follows).
// Fixed width and height keep the room while it loads (no layout shift); the first pictures on a page pass `priority`
// (loaded at once, fetchpriority high: the `optimize-image-priority` guide), the rest load lazily.
// No picture: the tinted frame with the drawn outline bag, hidden from screen readers (the product's name is beside it).
import { cn } from "./cn"

type Props = {
  src: string | null
  /** The product's name (the words in the picture, if any). */
  alt: string
  /** The width and height in px the picture is cut to on the server (square). */
  size?: number
  priority?: boolean
  /** false = no look of its own: the older card and product page style their pictures in their CSS files. */
  framed?: boolean
  className?: string
}

export function ProductImage({ src, alt, size = 400, priority = false, framed = true, className }: Props) {
  if (!src) {
    const frame = framed && "aspect-square w-full rounded-md bg-surface bg-(image:--art-bag) bg-size-[38%] bg-center bg-no-repeat"
    return <div className={cn("media", frame, className)} aria-hidden="true" />
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading={priority ? undefined : "lazy"}
      fetchPriority={priority ? "high" : undefined}
      decoding="async"
      className={cn(framed && "aspect-square h-auto w-full rounded-md bg-card object-contain p-[6%]", className) || undefined}
    />
  )
}
