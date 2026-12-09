// The pieces every screen is built from.

import { Camera, CheckCircle2, ChevronLeft, ChevronRight, TriangleAlert, X, type LucideIcon } from "lucide-react"
import { useEffect, useRef, useState, type ReactNode } from "react"
import { cn } from "@/admin/lib/utils"
import { known, num, t } from "@/admin/lang"
import { cameraCanScan, deliverTo, scanBoxIn } from "@/admin/logic/scanner"

/** The screen's title and what it is for, with its main actions beside it. */
export function PageHead({ title, sub, icon: Icon, inner, children }: { title: string; sub?: string; icon?: LucideIcon; /** One thing inside a section (an order, a product). */ inner?: boolean; children?: ReactNode }) {
  return (
    <div className={cn("page-head enter", inner && "page-head-inner")}>
      {Icon && (
        <span className="hidden h-11 w-11 flex-none place-items-center rounded-[14px] bg-(--acc-btn) text-white sm:grid">
          <Icon size={21} aria-hidden />
        </span>
      )}
      <div className="mr-auto min-w-0 flex-1">
        <h1 className={inner ? undefined : "page-title"}>{title}</h1>
        {sub && <p className="m-0 text-[13.5px] text-(--tx2)">{sub}</p>}
      </div>
      {children}
    </div>
  )
}

/** The key that does the same, shown where there is a keyboard. */
export const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="hidden rounded-[5px] border border-current px-1.5 font-mono text-[12px] leading-[18px] font-medium opacity-60 lg:inline-block">{children}</kbd>
)

/** Runs `act` when the key is pressed. A plain key is ignored while something is being typed or a panel is open. */
export function useKey(key: string, act: () => void) {
  const latest = useRef(act)
  latest.current = act
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.key !== key || event.metaKey || event.ctrlKey || event.altKey) return
      const typing = (event.target as HTMLElement | null)?.closest?.("input, textarea, select, [contenteditable], dialog")
      if (typing && !/^F\d+$/.test(key)) return
      event.preventDefault()
      latest.current()
    }
    window.addEventListener("keydown", press)
    return () => window.removeEventListener("keydown", press)
  }, [key])
}

export function Panel({ title, sub, children }: { title?: string; sub?: string; children: ReactNode }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-[16px] border border-(--bd) bg-(--card) shadow-(--shadow)">
      {title && (
        <div className="px-5 pt-4 pb-2">
          <div className="text-[13px] font-semibold">{title}</div>
          {sub && <div className="text-[12px] text-(--tx3)">{sub}</div>}
        </div>
      )}
      {children}
    </div>
  )
}

/** One choice out of a few, side by side. */
export function Segmented<T extends string | number>({
  label,
  value,
  onChange,
  options,
}: {
  label: string
  value: T | null
  onChange: (value: T) => void
  options: readonly (readonly [T, string])[]
}) {
  return (
    <div role="group" aria-label={label} className="ui-reset inline-flex max-w-full overflow-x-auto rounded-[10px] border border-(--bd) bg-(--card2) p-0.5">
      {options.map(([key, text]) => (
        <button
          key={key}
          type="button"
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          className={cn("h-9 rounded-[8px] px-3 text-[13px] font-medium whitespace-nowrap text-(--tx3)", value === key && "bg-(--card) text-(--tx) shadow-sm")}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

const TONES = {
  good: "bg-[color-mix(in_srgb,var(--good)_14%,transparent)] text-(--good)",
  bad: "bg-[color-mix(in_srgb,var(--bad)_14%,transparent)] text-(--bad)",
  warn: "bg-[color-mix(in_srgb,var(--warn)_16%,transparent)] text-(--warn)",
  plain: "bg-(--hv) text-(--tx2)",
}

export function Badge({ tone = "plain", children }: { tone?: keyof typeof TONES; children: ReactNode }) {
  return <span className={cn("inline-block rounded-full px-2.5 py-0.5 text-[12px] font-semibold first-letter:uppercase", TONES[tone])}>{children}</span>
}

export const Empty = ({ children }: { children: ReactNode }) => <div className="px-2 py-4 text-[12.5px] text-(--tx3)">{children}</div>

/* ── notices that appear and go away ──────────────────────────────────── */

type Notice = { id: number; text: string; bad: boolean }
const NOTICE = "shop-admin-notice"

/** Says something happened, from anywhere. A message with Bangla in a file of words (a refusal from the server) shows in
 * Bangla; give a sentence of your own already translated: `toast(t("Order confirmed"))`. */
export function toast(text: string, bad = false) {
  window.dispatchEvent(new CustomEvent(NOTICE, { detail: { text: known(text), bad } }))
}

let lastNotice = 0

export function Toaster() {
  const [notices, setNotices] = useState<Notice[]>([])
  useEffect(() => {
    const add = (event: Event) => {
      const { text, bad } = (event as CustomEvent<Omit<Notice, "id">>).detail
      const id = ++lastNotice
      setNotices((now) => [...now.slice(-2), { id, text, bad }])
      setTimeout(() => setNotices((now) => now.filter((n) => n.id !== id)), bad ? 7000 : 3500)
    }
    window.addEventListener(NOTICE, add)
    return () => window.removeEventListener(NOTICE, add)
  }, [])
  // a manual popover sits above an open side panel; showing it again puts it back on top
  const layer = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = layer.current
    if (!element?.showPopover) return
    if (element.matches(":popover-open")) element.hidePopover()
    if (notices.length) element.showPopover()
  }, [notices])
  return (
    <div ref={layer} popover="manual" aria-live="polite" className="notices">
      {notices.map((n) => (
        <div key={n.id} role={n.bad ? "alert" : "status"} className="enter pointer-events-auto flex w-full max-w-[380px] items-center gap-3 rounded-[14px] border border-(--bd2) bg-(--card) px-4 py-3 text-[14px] font-medium shadow-[0_18px_50px_-16px_rgba(0,0,0,.45)]">
          {n.bad ? <TriangleAlert size={18} className="flex-none text-(--bad)" aria-hidden /> : <CheckCircle2 size={18} className="flex-none text-(--good)" aria-hidden />}
          <span className="min-w-0 flex-1">{n.text}</span>
          {n.bad && (
            <button type="button" className="quiet tap ml-auto min-h-8! px-2! py-0!" aria-label={t("Close this message")} onClick={() => setNotices((now) => now.filter((m) => m.id !== n.id))}>
              <X size={15} aria-hidden />
            </button>
          )}
        </div>
      ))}
    </div>
  )
}

/* ── a panel from the side (from the bottom on a phone) ───────────────── */

/** A native modal dialog: Escape closes it and the focus stays inside. */
export function Drawer({ title, sub, wide, onClose, children }: { title: string; sub?: string; /** Room for a table: most of the screen on a computer. */ wide?: boolean; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])
  // a panel with a scan box gets the phone camera's Scan button beside its Close
  const scannable = useScanBox(() => dialog.current, false)
  return (
    <dialog ref={dialog} aria-label={title} onClose={onClose} onClick={(e) => e.target === e.currentTarget && onClose()} className={cn("drawer", wide && "drawer-wide")}>
      <div className="flex h-full flex-col">
        <div className="ui-reset flex items-start gap-3 border-b border-(--bd) px-5 py-4">
          <div className="mr-auto min-w-0">
            <div className="text-[16px] font-semibold">{title}</div>
            {sub && <div className="truncate text-[12.5px] text-(--tx3)">{sub}</div>}
          </div>
          {scannable && <CameraScan box={() => (dialog.current ? scanBoxIn(dialog.current) : null)} />}
          <button type="button" aria-label={t("Close")} onClick={onClose} className="grid! h-9 w-9 flex-none place-items-center rounded-[10px] hover:bg-(--hv)">
            <X size={19} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </dialog>
  )
}

/* ── counts that are also filters ─────────────────────────────────────── */

export type StatTab<T extends string> = { key: T; /** A figure only, not a filter. */ fixed?: boolean; label: string; count: number | string; hint: string; icon: LucideIcon; tone: "plain" | "good" | "warn" | "bad" }

const ICON_TONE = {
  plain: "bg-(--acc2) text-(--acc)",
  good: "bg-[color-mix(in_srgb,var(--good)_14%,transparent)] text-(--good)",
  warn: "bg-[color-mix(in_srgb,var(--warn)_16%,transparent)] text-(--warn)",
  bad: "bg-[color-mix(in_srgb,var(--bad)_14%,transparent)] text-(--bad)",
}

export function StatTabs<T extends string>({ label, value, onChange, items }: { label: string; value: T | null; onChange?: (key: T) => void; items: StatTab<T>[] }) {
  return (
    <div role="group" aria-label={label} className="ui-reset mb-3 grid grid-cols-[repeat(auto-fit,minmax(64px,1fr))] gap-1.5 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))] sm:gap-3">
      {items.map((item, i) => {
        const Icon = item.icon
        const body = (
          <>
            <span className={cn("hidden h-9 w-9 flex-none place-items-center rounded-[11px] sm:grid", ICON_TONE[item.tone])}>
              <Icon size={18} aria-hidden />
            </span>
            <span className="flex min-w-0 flex-col-reverse items-center text-center sm:flex-col sm:items-start sm:text-left">
              <span className="block text-[12px] leading-tight font-medium text-(--tx2) sm:truncate sm:text-[12px]">{item.label}</span>
              <span className="block max-w-full truncate text-[16px] leading-tight font-semibold tracking-[-0.02em] tabular-nums sm:text-[20px]">{typeof item.count === "number" ? num(item.count) : item.count}</span>
              <span className="hidden truncate text-[12px] text-(--tx3) sm:block">{item.hint}</span>
            </span>
          </>
        )
        const look = cn("enter flex! items-center justify-center! gap-3 rounded-[14px] border! border-(--bd)! bg-(--card)! px-1! py-2! shadow-(--shadow) sm:justify-start! sm:rounded-[16px] sm:p-3.5!", value === item.key && "border-(--acc)! ring-3 ring-(--acc2)")
        return onChange && !item.fixed ? (
          <button key={item.key} type="button" aria-pressed={value === item.key} onClick={() => onChange(item.key)} className={cn(look, "transition-transform hover:-translate-y-px")} style={{ animationDelay: `${i * 40}ms` }}>
            {body}
          </button>
        ) : (
          <div key={item.key} className={cn(look, item.fixed && "max-sm:col-span-full")} style={{ animationDelay: `${i * 40}ms` }}>
            {body}
          </div>
        )
      })}
    </div>
  )
}

export function Pager({ offset, limit, count, onOffset }: { offset: number; limit: number; count: number; onOffset: (offset: number) => void }) {
  if (count <= limit && offset === 0) return null
  return (
    <div className="my-3 flex items-center justify-center gap-3">
      <button type="button" className="quiet" aria-label={t("Previous page")} disabled={offset === 0} onClick={() => onOffset(Math.max(0, offset - limit))}>
        <ChevronLeft size={17} aria-hidden />
      </button>
      <span className="soft tabular-nums">
        {t("{from}–{to} of {count}", { from: count === 0 ? 0 : offset + 1, to: Math.min(offset + limit, count), count })}
      </span>
      <button type="button" className="quiet" aria-label={t("Next page")} disabled={offset + limit >= count} onClick={() => onOffset(offset + limit)}>
        <ChevronRight size={17} aria-hidden />
      </button>
    </div>
  )
}

/** Grey bars in place of a list that is still on its way. */
export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div role="status" aria-label={t("Loading")}>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="my-2.5 h-[68px] animate-pulse rounded-[16px] bg-(--hv)" />
      ))}
    </div>
  )
}

export function Nothing({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="card enter py-9! text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-[14px] bg-(--acc2) text-(--acc)">
        <Icon size={22} aria-hidden />
      </span>
      <p className="mb-1! text-[15px] font-semibold">{title}</p>
      {children && <div className="soft">{children}</div>}
    </div>
  )
}

/** A search box that tells its screen once the typing pauses. */
export function Search({ label, onSearch, focus, scan }: { label: string; onSearch: (words: string) => void; /** Ready to type into (not on touch screens). */ focus?: boolean; /** A serial scanner's codes come here. */ scan?: boolean }) {
  const [typed, setTyped] = useState("")
  const tell = useRef(onSearch)
  tell.current = onSearch
  const first = useRef(true)
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const timer = setTimeout(() => tell.current(typed.trim()), 300)
    return () => clearTimeout(timer)
  }, [typed])
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus && window.matchMedia("(pointer: fine)").matches) box.current?.focus()
  }, [focus])
  return <input ref={box} type="search" data-scan={scan || undefined} aria-label={label} placeholder={label} value={typed} onChange={(e) => setTyped(e.target.value)} />
}

/* ── the phone's camera as a barcode scanner ──────────────────────────── */

/** Whether the part of the page `root` gives has a scan box, kept up to date as the screen changes. `outsideDialogs`:
 * only the page's own boxes, not an open panel's (the panel has its own button). False where the camera cannot scan. */
export function useScanBox(root: () => ParentNode | null, outsideDialogs: boolean) {
  const [has, setHas] = useState(false)
  const where = useRef(root)
  where.current = root
  useEffect(() => {
    if (!cameraCanScan(window as unknown as Parameters<typeof cameraCanScan>[0])) return
    let frame = 0
    const look = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const scope = where.current()
        setHas(!!scope && !!scanBoxIn(scope, outsideDialogs))
      })
    }
    look()
    const watcher = new MutationObserver(look)
    watcher.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-scan"] })
    return () => {
      cancelAnimationFrame(frame)
      watcher.disconnect()
    }
  }, [outsideDialogs])
  return has
}

type Found = { rawValue: string }
type Detector = { detect(source: HTMLVideoElement): Promise<Found[]> }
type DetectorClass = { new (options?: { formats: string[] }): Detector; getSupportedFormats?(): Promise<string[]> }

/** "Scan": opens the camera; the first code it reads goes into the scan box `box` gives (looked up at the tap), as if
 * typed and Enter pressed, the same as a USB scanner. Only shown where the camera can scan. */
export function CameraScan({ box }: { box: () => HTMLInputElement | null }) {
  const [open, setOpen] = useState(false)
  const target = useRef<HTMLInputElement | null>(null)
  return (
    <>
      <button
        type="button"
        className="quiet min-h-9! flex-none gap-1.5! px-3! py-0!"
        onClick={() => {
          target.current = box()
          setOpen(true)
        }}
      >
        <Camera size={17} aria-hidden /> {t("Scan")}
      </button>
      {open && (
        <CameraSheet
          onClose={() => setOpen(false)}
          onCode={(code) => {
            setOpen(false)
            const into = target.current
            if (into?.isConnected) deliverTo(into, code)
          }}
        />
      )}
    </>
  )
}

function CameraSheet({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [problem, setProblem] = useState("")
  const found = useRef(onCode)
  found.current = onCode
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])
  useEffect(() => {
    const Reader = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector
    if (!Reader) return
    let live = true
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then(async (camera) => {
        // closed before the camera answered (or React's second start in development)
        if (!live) return camera.getTracks().forEach((track) => track.stop())
        stream = camera
        const screen = video.current
        if (!screen) return
        screen.srcObject = camera
        await screen.play().catch(() => {})
        const formats = await Reader.getSupportedFormats?.().catch(() => undefined)
        const reader = formats?.length ? new Reader({ formats }) : new Reader()
        const look = async () => {
          if (!live) return
          try {
            if (screen.readyState >= 2) {
              const code = (await reader.detect(screen)).map((c) => c.rawValue.trim()).find(Boolean)
              if (code && live) {
                live = false
                // the page behind must take the code, so the sheet goes first
                dialog.current?.close()
                found.current(code)
                return
              }
            }
          } catch {
            // this picture could not be read; the next one may
          }
          timer = setTimeout(() => void look(), 150)
        }
        void look()
      })
      .catch(() => live && setProblem(t("The camera did not open. Allow the camera for this site in the browser, then try again.")))
    return () => {
      live = false
      clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
    }
  }, [])
  return (
    <dialog ref={dialog} aria-label={t("Scan with the camera")} onClose={onClose} className="camera-sheet">
      <div className="ui-reset flex items-center gap-3 px-4 py-3">
        <span className="mr-auto text-[15px] font-semibold">{t("Point the camera at the barcode")}</span>
        <button type="button" aria-label={t("Close")} onClick={onClose} className="grid! h-11 w-11 flex-none place-items-center rounded-[10px] hover:bg-(--hv)">
          <X size={20} aria-hidden />
        </button>
      </div>
      {problem ? <p className="px-4 pb-6 text-(--bad)">{problem}</p> : <video ref={video} muted playsInline className="camera-view" />}
    </dialog>
  )
}
