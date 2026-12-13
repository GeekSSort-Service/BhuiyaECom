"use client"
// A panel over the page: the bag drawer (end), the category drawer (start), the filters on a phone (bottom), a short
// question (center). A native modal <dialog> (the dialog guide): the browser makes the page inert, keeps the focus inside, puts the focus back on the opener
// when it closes, and closes it on Esc or the phone's back gesture; closedby="any" adds a click on the backdrop (with a small
// fallback for Safari, which lacks closedby). No role, aria-modal, focus trap or Esc handler of our own.
// The caller holds `open`; every close (button, Esc, backdrop, back) ends in the dialog's "close" event, which calls onClose.
// dismiss="request" drops the backdrop click (closedby="closerequest", the modal default): for a form, where a stray click
// outside must not hide what was typed; Esc, the back gesture and the close button still close it.
// Scroll: the page stays put without touching <html> or <body> (no scrollbar jump): overscroll-behavior on the dialog and its
// backdrop stops the gesture there (the prevent-page-scroll guide); the content scrolls inside its own box.
// Motion: fade in/out always (short); the slide (from the end or the bottom, or a small rise for center) only under
// motion-safe. Entry uses @starting-style; the exit plays where display/overlay can transition (Chrome), elsewhere it is instant.
import { useEffect, useId, useRef, type PointerEvent, type ReactNode } from "react"
import { t } from "@/shop/i18n/t"
import { cn } from "./cn"
import { IconButton } from "./IconButton"

const base =
  "m-0 max-h-none max-w-none overflow-hidden overscroll-contain bg-card p-0 text-ink shadow-overlay open:flex open:flex-col " +
  "opacity-0 open:opacity-100 starting:open:opacity-0 transition-[opacity,translate,display,overlay] duration-200 ease-out-soft transition-discrete " +
  "motion-reduce:duration-100 backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-ink/0 open:backdrop:bg-ink/55 " +
  "starting:open:backdrop:bg-ink/0 backdrop:transition-[background-color,display,overlay] backdrop:duration-200 backdrop:transition-discrete " +
  "forced-colors:border forced-colors:border-[CanvasText]"

/** Where it comes from, its size and its slide. Safe-area padding keeps words clear of a phone's notch and home bar. */
export const sheetSides = {
  end:
    "inset-y-0 start-auto end-0 h-dvh w-full pt-[env(safe-area-inset-top)] md:w-[26rem] md:rounded-s-xl " +
    "motion-safe:translate-x-full motion-safe:open:translate-x-0 motion-safe:starting:open:translate-x-full " +
    "rtl:motion-safe:-translate-x-full rtl:motion-safe:open:translate-x-0 rtl:motion-safe:starting:open:-translate-x-full",
  start:
    "inset-y-0 start-0 end-auto h-dvh w-[min(22rem,calc(100%-3rem))] pt-[env(safe-area-inset-top)] rounded-e-xl " +
    "motion-safe:-translate-x-full motion-safe:open:translate-x-0 motion-safe:starting:open:-translate-x-full " +
    "rtl:motion-safe:translate-x-full rtl:motion-safe:open:translate-x-0 rtl:motion-safe:starting:open:translate-x-full",
  bottom:
    "inset-x-0 top-auto bottom-0 mx-auto max-h-[85dvh] w-full rounded-t-xl md:max-w-[40rem] " +
    "motion-safe:translate-y-full motion-safe:open:translate-y-0 motion-safe:starting:open:translate-y-full",
  center:
    "inset-0 m-auto h-fit max-h-[min(85dvh,40rem)] w-[min(32rem,calc(100%-2rem))] rounded-xl " +
    "motion-safe:translate-y-4 motion-safe:open:translate-y-0 motion-safe:starting:open:translate-y-4",
  // a whole task (the checkout): the full screen on a phone, a tall centred box from 48rem
  tall:
    "inset-0 m-auto h-dvh w-full pt-[env(safe-area-inset-top)] md:h-[min(92dvh,56rem)] md:w-[min(42rem,calc(100%-3rem))] md:rounded-xl md:pt-0 " +
    "motion-safe:translate-y-4 motion-safe:open:translate-y-0 motion-safe:starting:open:translate-y-4",
} as const

type Props = {
  open: boolean
  /** Called after it has closed, however that happened. Set `open` to false here. */
  onClose: () => void
  side?: keyof typeof sheetSides
  /** The heading at the top; it also names the dialog. */
  title: ReactNode
  children: ReactNode
  /** Actions that stay in view under the scrolling content ("Go to checkout"). */
  footer?: ReactNode
  /** What closes it besides its button: "any" adds a click on the backdrop (the default); "request" is Esc and back only. */
  dismiss?: "any" | "request"
  className?: string
}

// a press that starts and ends outside the panel is a click on the backdrop (a text drag that ends there is not)
const outside = (event: PointerEvent<HTMLDialogElement>) => {
  const box = event.currentTarget.getBoundingClientRect()
  return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom
}

export function Sheet({ open, onClose, side = "end", title, children, footer, dismiss = "any", className }: Props) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedOutside = useRef(false)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    else if (!open && dialog.open) dialog.close()
  }, [open])
  const noClosedBy = () => dismiss === "any" && typeof HTMLDialogElement !== "undefined" && !("closedBy" in HTMLDialogElement.prototype)
  return (
    <dialog
      ref={ref}
      closedby={dismiss === "any" ? "any" : "closerequest"}
      aria-labelledby={titleId}
      data-side={side}
      onClose={onClose}
      onPointerDown={(event) => {
        pressedOutside.current = noClosedBy() && outside(event)
      }}
      onPointerUp={(event) => {
        if (pressedOutside.current && outside(event)) ref.current?.close()
        pressedOutside.current = false
      }}
      className={cn(base, sheetSides[side], className)}
    >
      {side === "bottom" ? <span aria-hidden="true" className="mx-auto mt-2 h-1.5 w-10 shrink-0 rounded-pill bg-line" /> : null}
      <header className="flex shrink-0 items-center gap-3 border-b border-line py-2 ps-5 pe-2">
        <h1 id={titleId} className="min-w-0 flex-1 font-display text-lg font-extrabold leading-tight">
          {title}
        </h1>
        <IconButton icon="close" label={t("sheet.close")} onClick={() => ref.current?.close()} />
      </header>
      {/* focusable, so the arrow keys can scroll it even when it holds no link or button (a list of bag lines); relative, so
          an absolute child (an sr-only text, a hidden error line) is clipped here instead of making the dialog itself scroll */}
      <div
        role="group"
        aria-labelledby={titleId}
        tabIndex={0}
        className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-4 focus-visible:-outline-offset-3"
      >
        {children}
      </div>
      {footer ? (
        <footer className="shrink-0 border-t border-line bg-card px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</footer>
      ) : (
        <span aria-hidden="true" className="h-[env(safe-area-inset-bottom)] shrink-0" />
      )}
    </dialog>
  )
}
