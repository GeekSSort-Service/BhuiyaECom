"use client"
// The product's pictures (the carousel guide): native scroll-snap, one picture in view, so swipe, trackpad and the keyboard work
// with no script. Several pictures: the row is a named group the keyboard can focus (arrows, Home, End move a picture at a
// time), with one thumbnail button per picture ("Show picture 2 of 3", the current one ringed: shape, not colour alone) and,
// from 48rem, back/next buttons that wrap. A polite status says "Picture 2 of 3" only after the shopper moves it. No zoom.
// No picture: the drawn bag on cream. Sold out: greyed.
import { useEffect, useRef, useState, type KeyboardEvent } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { IconButton } from "@/shop/ui/IconButton"
import { ProductImage } from "@/shop/ui/ProductImage"

type Props = { images: Array<{ id: string; url: string }>; title: string; soldOut?: boolean; className?: string }

const frame = "aspect-square w-full rounded-xl border border-line bg-card"
const picture = "size-full object-contain p-[7%]"
const grey = "opacity-60 grayscale"

export function ProductGallery({ images, title, soldOut, className }: Props) {
  const track = useRef<HTMLDivElement>(null)
  const [current, setCurrent] = useState(0)
  const [status, setStatus] = useState("")
  const total = images.length

  useEffect(() => {
    const node = track.current
    if (!node || total < 2) return
    let frameId = 0
    const onScroll = () => {
      cancelAnimationFrame(frameId)
      frameId = requestAnimationFrame(() => {
        if (node.clientWidth > 0) setCurrent(Math.min(total - 1, Math.round(Math.abs(node.scrollLeft) / node.clientWidth)))
      })
    }
    node.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      node.removeEventListener("scroll", onScroll)
      cancelAnimationFrame(frameId)
    }
  }, [total])

  if (total === 0) return <ProductImage src={null} alt={title} className={cn(frame, "bg-surface", className)} />
  if (total === 1) {
    return (
      <div className={cn(frame, "overflow-hidden", className)}>
        <ProductImage src={images[0].url} alt={title} size={800} priority framed={false} className={cn(picture, soldOut && grey)} />
      </div>
    )
  }

  const go = (wanted: number) => {
    const next = (wanted + total) % total
    const node = track.current
    setCurrent(next)
    setStatus(t("product.pictureNow", { n: next + 1, total }))
    const smooth = !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    node?.scrollTo({ left: next * node.clientWidth * (getComputedStyle(node).direction === "rtl" ? -1 : 1), behavior: smooth ? "smooth" : "auto" })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: total - 1 }
    if (!(event.key in moves)) return
    event.preventDefault()
    go(Math.max(0, Math.min(total - 1, moves[event.key])))
  }

  return (
    <div className={cn("grid min-w-0 gap-3", className)}>
      <div className="relative">
        <div
          ref={track}
          role="group"
          aria-label={t("product.pictures", { name: title })}
          tabIndex={0}
          onKeyDown={onKeyDown}
          className={cn(frame, "flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] focus-visible:outline-offset-3 [&::-webkit-scrollbar]:hidden")}
        >
          {images.map((image, index) => (
            <div key={image.id} className="flex-[0_0_100%] snap-center">
              <ProductImage src={image.url} alt={title} size={800} priority={index === 0} framed={false} className={cn(picture, soldOut && grey)} />
            </div>
          ))}
        </div>
        <IconButton icon="chevron-left" variant="secondary" label={t("product.prevPicture")} onClick={() => go(current - 1)} className="absolute start-3 top-1/2 hidden -translate-y-1/2 shadow-card md:inline-grid" />
        <IconButton icon="chevron-right" variant="secondary" label={t("product.nextPicture")} onClick={() => go(current + 1)} className="absolute end-3 top-1/2 hidden -translate-y-1/2 shadow-card md:inline-grid" />
      </div>
      <p role="status" className="sr-only">{status}</p>
      <div className="-m-1.5 flex gap-2 overflow-x-auto p-1.5 [scrollbar-width:none]">
        {images.map((image, index) => (
          <button
            key={image.id}
            type="button"
            aria-label={t("product.picture", { n: index + 1, total })}
            aria-current={index === current ? "true" : undefined}
            onClick={() => go(index)}
            className={cn(
              "grid size-16 shrink-0 cursor-pointer place-items-center overflow-hidden rounded-md border border-line bg-card p-1 transition-[border-color,box-shadow,opacity] duration-120 md:size-18",
              "opacity-75 hover:border-brand-deep hover:opacity-100 aria-current:border-brand-deep aria-current:opacity-100 aria-current:ring-2 aria-current:ring-brand-deep forced-colors:aria-current:border-[Highlight]",
            )}
          >
            <ProductImage src={image.url} alt="" size={160} framed={false} className="size-full object-contain" />
          </button>
        ))}
      </div>
    </div>
  )
}
