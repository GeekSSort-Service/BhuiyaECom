"use client"
// A product picture that opens large. The picture is a button (its name: the alt text, then "(enlarge picture)"); it opens a
// centred Sheet with the large picture in a box that scrolls both ways, so a finger drags, a trackpad or wheel scrolls, and
// the arrow keys move it (the box is focusable). Zoom in/out buttons (1x to 3x, aria-disabled at the ends so the focus stays)
// and a tap on the picture step the size; a polite status says the level. Pinch stays the browser's own. No libraries.
// On a fine pointer the small picture also grows a little under the pointer (only when motion is allowed).
import { useRef, useState, type MouseEvent, type PointerEvent } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "@/shop/ui/cn"
import { IconButton } from "@/shop/ui/IconButton"
import { Sheet } from "@/shop/ui/Sheet"
import { ShellIcon } from "./ShellIcon"

const LEVELS = [1, 2, 3] as const

type Props = {
  src: string
  /** A bigger file for the zoomed view, when the server has one. */
  largeSrc?: string | null
  alt: string
  /** The small picture's size in px (square by default), so nothing jumps while it loads. */
  width?: number
  height?: number
  className?: string
}

export function ProductZoom({ src, largeSrc, alt, width = 600, height = width, className }: Props) {
  const [open, setOpen] = useState(false)
  const [level, setLevel] = useState(0)
  const pan = useRef<HTMLDivElement>(null)
  const scale = LEVELS[level] ?? 1

  // keeps the spot under the tap (or the centre, for the buttons) in place while the picture grows
  const zoomTo = (next: number, at?: { x: number; y: number }) => {
    const box = pan.current
    const to = Math.min(LEVELS.length - 1, Math.max(0, next))
    if (to === level) return
    if (box) {
      const x = (at?.x ?? box.clientWidth / 2) + box.scrollLeft
      const y = (at?.y ?? box.clientHeight / 2) + box.scrollTop
      const ratio = (LEVELS[to] ?? 1) / scale
      requestAnimationFrame(() => box.scrollTo?.({ left: x * ratio - (at?.x ?? box.clientWidth / 2), top: y * ratio - (at?.y ?? box.clientHeight / 2) }))
    }
    setLevel(to)
  }
  const tapZoom = (event: MouseEvent<HTMLImageElement>) => {
    const box = pan.current?.getBoundingClientRect()
    const at = box ? { x: event.clientX - box.left, y: event.clientY - box.top } : undefined
    zoomTo(level === LEVELS.length - 1 ? 0 : level + 1, at)
  }
  const lens = (event: PointerEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty("--zx", `${((event.clientX - box.left) / box.width) * 100}%`)
    event.currentTarget.style.setProperty("--zy", `${((event.clientY - box.top) / box.height) * 100}%`)
  }

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        onPointerMove={lens}
        className={cn("group relative block w-full cursor-zoom-in overflow-hidden rounded-xl border border-line bg-card focus-visible:outline-offset-3", className)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={src}
          alt={alt}
          width={width}
          height={height}
          decoding="async"
          className="aspect-square h-auto w-full object-contain p-[6%] [transform-origin:var(--zx,50%)_var(--zy,50%)] transition-[scale] duration-200 ease-out-soft pointer-fine:motion-safe:group-hover:scale-[1.6]"
        />
        {" "}
        <span className="sr-only">{t("shell.zoom.open")}</span>
        <span aria-hidden="true" className="absolute end-3 bottom-3 grid size-10 place-items-center rounded-full border border-line bg-card/90 text-ink shadow-card">
          <ShellIcon name="expand" size={18} />
        </span>
      </button>
      <Sheet
        open={open}
        side="center"
        title={alt}
        onClose={() => {
          setOpen(false)
          setLevel(0)
        }}
        className="h-[min(92dvh,56rem)] max-h-[92dvh] w-[min(64rem,calc(100%-1rem))]"
        footer={
          <div className="flex items-center gap-3">
            <p className="min-w-0 flex-1 text-[0.8125rem] text-muted max-sm:sr-only">{t("shell.zoom.hint")}</p>
            <span aria-hidden="true" className="flex-1 sm:hidden" />
            <IconButton icon="minus" label={t("shell.zoom.out")} variant="secondary" aria-disabled={level === 0 || undefined} onClick={() => zoomTo(level - 1)} />
            <span role="status" className="min-w-16 text-center text-sm font-bold whitespace-nowrap tabular-nums">
              {t("shell.zoom.level", { n: scale })}
            </span>
            <IconButton icon="plus" label={t("shell.zoom.in")} variant="secondary" aria-disabled={level === LEVELS.length - 1 || undefined} onClick={() => zoomTo(level + 1)} />
          </div>
        }
      >
        <div
          ref={pan}
          role="group"
          aria-label={t("shell.zoom.pan")}
          tabIndex={0}
          data-zoom={scale}
          className="-mx-5 -my-4 flex h-[calc(100%+2rem)] overflow-auto overscroll-contain bg-card [touch-action:pan-x_pan-y_pinch-zoom] focus-visible:-outline-offset-3"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={largeSrc || src}
            alt={alt}
            width={1200}
            height={1200}
            decoding="async"
            onClick={tapZoom}
            style={{ width: `${scale * 100}%` }}
            className={cn("m-auto block h-auto max-w-none shrink-0 object-contain", scale === 1 ? "max-h-full w-auto cursor-zoom-in" : "cursor-zoom-out")}
          />
        </div>
      </Sheet>
    </>
  )
}
