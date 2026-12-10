// The frame around every screen. From 1024px: a grouped side menu that can be searched and folded to icons. Below that:
// a top bar with the screen's name, a tab bar at the bottom and a "More" sheet with the rest (spec/08 §1.3 and §1.4).
// The everyday pages are on top; two groups of rarely used pages stay folded until opened (menu.ts).

import {
  AppWindow, ArrowLeft, Banknote, Bell, Boxes, ChevronDown, ClipboardList, FolderTree, Gift, Heart, History, Image, Layers, LayoutDashboard, LifeBuoy, LogOut, Mail,
  Megaphone, Menu, Newspaper, ScanBarcode, Package, PackagePlus, PanelLeftClose, PanelLeftOpen, Percent, Settings, Star,
  Ticket, Truck, Upload, Users, Wallet, X, type LucideIcon,
} from "lucide-react"
import { useEffect, useRef, useState, type MouseEvent, type ReactNode, type TouchEvent } from "react"
import { get, ORDERS_CHANGED, type Schemas } from "./api"
import { activeTab, findPages, groupOpen, groupsFor, swipeCloses, TABS, titleFor, type Group, type Page } from "./logic/menu"
import { CameraScan, useScanBox } from "./components/ui/kit"
import { cn } from "./lib/utils"
import { connectScanner, scanBoxIn, useScanner } from "./logic/scanner"
import { num, words } from "./lang"

const t = words("shell")

const ICONS: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard, orders: ClipboardList, counter: Banknote,
  support: LifeBuoy, reminders: Bell, stock: Boxes, purchases: PackagePlus, products: Package, categories: FolderTree, collections: Layers, import: Upload,
  bundles: Gift, expenses: Wallet, tax: Percent, history: History, customers: Users, ads: Megaphone, loyalty: Heart, discounts: Ticket,
  reviews: Star, banners: Image, popups: AppWindow, blog: Newspaper, emails: Mail, couriers: Truck, settings: Settings,
}
/** What the phone's tabs are called: shorter than the menu where needed. */
const TAB_NAMES: Record<string, string> = { dashboard: "Today", orders: "Orders", stock: "Inventory", products: "Products" }

const FOLDED = "shop-admin-menu-folded"
const wasFolded = () => {
  try {
    return localStorage.getItem(FOLDED) === "1"
  } catch {
    return false
  }
}

/** The folded groups the owner opened, remembered in this browser. */
const OPENED = "shop-admin-menu-opened"
function useOpened() {
  const [opened, setOpened] = useState<ReadonlySet<string>>(() => {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(OPENED) ?? "[]")
      return new Set(Array.isArray(kept) ? kept.filter((x): x is string => typeof x === "string") : [])
    } catch {
      return new Set()
    }
  })
  const toggle = (label: string) => {
    const next = new Set(opened)
    if (!next.delete(label)) next.add(label)
    setOpened(next)
    try {
      localStorage.setItem(OPENED, JSON.stringify([...next]))
    } catch {
      // only a convenience of this browser
    }
  }
  return { opened, toggle }
}

/** The shop's name as this browser last saw it, so the sign-in screen can show it before anyone has signed in. */
export const SHOP_NAME = "shop-admin-shop-name"

/** How many orders wait to be confirmed, for the badge. Looked up again on every change of screen, after a confirm or
 * cancel, and every minute for orders that arrive meanwhile. */
function useWaiting(owner: boolean, path: string) {
  const [waiting, setWaiting] = useState(0)
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const again = () => setTurn((n) => n + 1)
    const timer = setInterval(again, 60_000)
    window.addEventListener(ORDERS_CHANGED, again)
    return () => {
      clearInterval(timer)
      window.removeEventListener(ORDERS_CHANGED, again)
    }
  }, [])
  useEffect(() => {
    if (!owner) return
    let live = true
    get<Schemas["OrderList"]>("/admin/orders?status=pending&limit=1")
      .then((list) => live && setWaiting(list.count))
      .catch(() => {})
    return () => {
      live = false
    }
  }, [owner, path, turn])
  return waiting
}

function Item({ page, on, folded, badge, onClick }: { page: Page; on: boolean; folded?: boolean; badge?: number; onClick?: (event: MouseEvent<HTMLAnchorElement>) => void }) {
  const Icon = ICONS[page.key] ?? Boxes
  const label = t(page.label)
  const name = page.soon ? t("{page}, not built yet", { page: label }) : badge ? t("{page}, {n} waiting", { page: label, n: badge }) : label
  return (
    <a
      href={`#/${page.key}`}
      aria-current={on ? "page" : undefined}
      aria-label={name}
      title={folded ? name : undefined}
      onClick={onClick}
      className={cn(
        "relative flex min-h-9 items-center gap-3 rounded-[10px] px-3 text-[14px] font-medium hover:bg-(--hv) max-lg:min-h-11",
        page.soon && "text-(--tx3)",
        on && "bg-(--acc2) font-semibold text-(--tx)!",
        folded && "justify-center px-0",
      )}
    >
      {on && <span className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-(--acc)" />}
      <Icon size={18} className={cn("flex-none", on ? "text-(--acc)" : "text-(--tx3)")} aria-hidden />
      {!folded && <span className="mr-auto truncate">{label}</span>}
      {!folded && page.soon && <span className="rounded-full border border-(--bd2) px-1.5 text-[12px] font-medium text-(--tx3)">{t("soon")}</span>}
      {!!badge && (
        <span className={cn("rounded-full bg-(--acc-btn) px-1.5 text-[12px] font-semibold text-white tabular-nums", folded && "absolute top-0 right-1 text-[12px]")}>{num(badge)}</span>
      )}
    </a>
  )
}

/** The menu's groups. A folded group shows only its name (a button) until opened; in the narrow menu, one icon. */
function Groups({ found, section, searching, folded, waiting, onItem }: { found: Group[]; section: string; searching: boolean; folded?: boolean; waiting: number; onItem?: (event: MouseEvent<HTMLAnchorElement>, key: string) => void }) {
  const { opened, toggle } = useOpened()
  return found.map((group, i) => {
    const open = groupOpen(group, opened, section, searching)
    const name = t(group.label)
    return (
      <div key={group.label} className="mb-3">
        {folded ? (
          i > 0 && <div className="mx-3 mb-2 border-t border-(--bd)" />
        ) : group.folded && !searching ? (
          <button type="button" aria-expanded={open} onClick={() => toggle(group.label)} className="flex! min-h-9 w-full items-center gap-2 rounded-[10px] border-0! bg-transparent! px-3! py-0! text-[12px] font-semibold tracking-[0.08em] text-(--tx3)! uppercase hover:bg-(--hv)! max-lg:min-h-11">
            <span className="mr-auto">{name}</span>
            <ChevronDown size={16} aria-hidden className={cn("transition-transform", open && "rotate-180")} />
          </button>
        ) : (
          <div className="px-3 pb-1 text-[12px] font-semibold tracking-[0.08em] text-(--tx3) uppercase">{name}</div>
        )}
        {folded && group.folded && !open ? (
          <button type="button" aria-expanded={false} aria-label={t("Open {group}", { group: name })} title={name} onClick={() => toggle(group.label)} className="grid! h-9 w-full place-items-center rounded-[10px] border-0! bg-transparent! p-0! text-(--tx3)! hover:bg-(--hv)!">
            <ChevronDown size={18} aria-hidden />
          </button>
        ) : (
          open &&
          group.pages.map((page) => (
            <Item key={page.key} page={page} on={section === page.key} folded={folded} badge={page.key === "orders" ? waiting : 0} onClick={onItem && ((event) => onItem(event, page.key))} />
          ))
        )}
      </div>
    )
  })
}

export function Shell({ path, me, shopName, onSignOut, children }: { path: string; me: Schemas["Staff"]; shopName: string | null; onSignOut: () => void; children: ReactNode }) {
  const [more, setMore] = useState(false)
  const [folded, setFolded] = useState(wasFolded)
  const [typed, setTyped] = useState("")
  const section = path.split("/")[0] ?? ""
  const owner = me.role === "owner"
  const tab = activeTab(path)
  const main = useRef<HTMLElement>(null)
  const back = path.includes("/")
  const waiting = useWaiting(owner, path)
  // the page's own scan box (not an open panel's), for the phone camera's Scan button in the top bar
  const scannable = useScanBox(() => main.current, true)
  useEffect(() => {
    try {
      if (shopName) localStorage.setItem(SHOP_NAME, shopName)
    } catch {
      // only a convenience of this browser
    }
  }, [shopName])
  const brand = shopName ?? t("Your shop")

  // The More sheet is a step in the browser's history, so the phone's Back button closes it. Back, Escape, the X, a tap
  // beside it and a swipe down all go back one step; the sheet closes when the browser has gone back.
  // going back is not at once: a second close meanwhile must not go back a second step
  const closing = useRef(false)
  const openMore = () => {
    closing.current = false
    history.pushState({ moreSheet: true }, "")
    setMore(true)
  }
  const closeMore = () => {
    if (closing.current) return
    closing.current = true
    if ((history.state as { moreSheet?: boolean } | null)?.moreSheet) history.back()
    else setMore(false)
  }
  useEffect(() => {
    if (!more) return
    const wentBack = () => setMore(false)
    window.addEventListener("popstate", wentBack)
    return () => window.removeEventListener("popstate", wentBack)
  }, [more])
  // a page picked in the sheet takes the sheet's place in the history, so Back then goes to the page before
  const goFromMore = (event: MouseEvent<HTMLAnchorElement>, key: string) => {
    event.preventDefault()
    setMore(false)
    location.replace(`#/${key}`)
  }

  // another screen: the sheet closes, the new screen starts at its top, and a keyboard or screen reader moves to it
  // (unless someone is typing in the screen itself)
  useEffect(() => {
    setMore(false)
    window.scrollTo(0, 0)
    const active = document.activeElement
    if (!active || active === document.body || !main.current?.contains(active)) main.current?.focus({ preventScroll: true })
  }, [path])

  const fold = () => {
    setFolded(!folded)
    setTyped("")
    try {
      localStorage.setItem(FOLDED, folded ? "0" : "1")
    } catch {
      // only a convenience of this browser
    }
  }
  const found = findPages(typed)

  const [quick, setQuick] = useState(false)
  useEffect(() => {
    if (!owner) return
    const open = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        setQuick(true)
      }
    }
    window.addEventListener("keydown", open)
    return () => window.removeEventListener("keydown", open)
  }, [owner])

  return (
    <div className={cn("min-h-screen lg:grid", folded ? "lg:grid-cols-[68px_1fr]" : "lg:grid-cols-[252px_1fr]")}>
      <a className="skip" href="#main" onClick={(e) => (e.preventDefault(), main.current?.focus())}>
        {t("Skip to the page")}
      </a>
      <aside className="ui-reset sticky top-0 hidden h-screen min-h-0 flex-col border-r border-(--bd) bg-(--card) lg:flex">
        <div className={cn("flex items-center gap-3 px-3 pt-3", folded && "flex-col gap-2 px-0")}>
          <span className="grid h-9 w-9 flex-none place-items-center rounded-[10px] bg-(--acc-btn) font-semibold text-white" aria-hidden>
            {brand.slice(0, 1).toUpperCase()}
          </span>
          {!folded && <span className="mr-auto truncate text-[15px] font-semibold">{brand}</span>}
          <button type="button" onClick={fold} aria-label={folded ? t("Open the menu") : t("Fold the menu")} aria-expanded={!folded} className="grid! h-9 w-9 place-items-center rounded-[10px] text-(--tx3) hover:bg-(--hv)">
            {folded ? <PanelLeftOpen size={18} aria-hidden /> : <PanelLeftClose size={18} aria-hidden />}
          </button>
        </div>
        {owner && !folded && (
          <div className="px-3 pt-3">
            <input type="search" aria-label={t("Search the menu")} placeholder={t("Search the menu  ⌘K")} value={typed} onChange={(e) => setTyped(e.target.value)} className="min-h-9! text-[14px]!" />
          </div>
        )}
        <nav aria-label={t("Menu")} className="mt-2 min-h-0 flex-1 overflow-y-auto px-2">
          {owner && found.length === 0 && <p className="px-3 text-[13px] text-(--tx3)">{t("No page matches that.")}</p>}
          {owner && <Groups found={found} section={section} searching={!!typed.trim()} folded={folded} waiting={waiting} />}
          {/* a cashier has the till and nothing else */}
          {!owner && groupsFor(me.role).flatMap((group) => group.pages.map((page) => <Item key={page.key} page={page} on folded={folded} />))}
        </nav>
        <div className={cn("flex items-center gap-2 border-t border-(--bd) p-2", folded && "flex-col")}>
          <span title={me.email} className="grid h-9 w-9 flex-none place-items-center rounded-full bg-(--acc2) font-semibold text-(--acc)">
            {me.name.slice(0, 1).toUpperCase()}
          </span>
          {!folded && (
            <div className="mr-auto min-w-0 leading-tight">
              <div className="truncate text-[13px] font-semibold">{me.name}</div>
              <div className="truncate text-[12px] text-(--tx3)">{me.email}</div>
            </div>
          )}
          <ScannerButton />
          <button type="button" onClick={onSignOut} aria-label={t("Sign out")} title={t("Sign out")} className="grid! h-9 w-9 flex-none place-items-center rounded-[10px] text-(--tx3) hover:bg-(--hv)">
            <LogOut size={18} aria-hidden />
          </button>
        </div>
      </aside>

      <div className="min-w-0">
        <header className="ui-reset sticky top-0 z-20 flex h-13 items-center gap-1 border-b border-(--bd) bg-(--card) px-2 lg:hidden">
          {back ? (
            <a href={`#/${section}`} aria-label={t("Back")} className="grid h-11 w-11 place-items-center">
              <ArrowLeft size={20} aria-hidden />
            </a>
          ) : (
            <span className="w-2" />
          )}
          <span className="mr-auto truncate text-[16px] font-semibold">{t(titleFor(path))}</span>
          {scannable && <CameraScan box={() => (main.current ? scanBoxIn(main.current, true) : null)} />}
          {!owner && (
            <button type="button" onClick={onSignOut} className="px-3! py-2! text-[14px] font-medium">
              {t("Sign out")}
            </button>
          )}
        </header>

        <main ref={main} id="main" tabIndex={-1} className="pb-24 outline-none lg:pb-6">{children}</main>
      </div>

      {owner && (
        <nav aria-label={t("Tabs")} className="ui-reset fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-(--bd) bg-(--card) pb-[env(safe-area-inset-bottom)] lg:hidden">
          {TABS.map((key) => {
            const Icon = ICONS[key] ?? Boxes
            return (
              <a key={key} href={`#/${key}`} aria-current={tab === key ? "page" : undefined} className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[12px] font-medium text-(--tx3)", tab === key && "text-(--acc)!")}>
                <Icon size={21} aria-hidden />
                {t(TAB_NAMES[key] ?? key)}
                {key === "orders" && waiting > 0 && <span className="absolute top-2 left-1/2 ml-2 rounded-full bg-(--acc-btn) px-1.5 text-[12px] font-semibold text-white">{num(waiting)}</span>}
              </a>
            )
          })}
          <button type="button" aria-haspopup="dialog" onClick={openMore} className={cn("flex! h-16 flex-col items-center justify-center gap-1! text-[12px] font-medium text-(--tx3)", (tab === "more" || more) && "text-(--acc)")}>
            <Menu size={21} aria-hidden />
            {t("More")}
          </button>
        </nav>
      )}

      {quick && <Quick onClose={() => setQuick(false)} />}
      {more && <More section={section} email={me.email} waiting={waiting} onClose={closeMore} onGo={goFromMore} onSignOut={onSignOut} />}
    </div>
  )
}

/** The rest of the screens, from the bottom of a phone. A native dialog: Escape closes it and focus stays inside. Back
 * closes it (see Shell), and so does a swipe down from its top or while its list is at the top. */
function More({ section, email, waiting, onClose, onGo, onSignOut }: { section: string; email: string; waiting: number; onClose: () => void; onGo: (event: MouseEvent<HTMLAnchorElement>, key: string) => void; onSignOut: () => void }) {
  const sheet = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [typed, setTyped] = useState("")
  const [pulled, setPulled] = useState(0)
  const start = useRef<{ x: number; y: number } | null>(null)
  useEffect(() => {
    if (!sheet.current?.open) sheet.current?.showModal()
  }, [])
  const found = findPages(typed)

  const touchStart = (event: TouchEvent) => {
    const touch = event.touches[0]
    const inList = list.current?.contains(event.target as Node) ?? false
    // inside the list a swipe down scrolls it, until it is at its top
    start.current = touch && (!inList || (list.current?.scrollTop ?? 0) <= 0) ? { x: touch.clientX, y: touch.clientY } : null
  }
  const touchMove = (event: TouchEvent) => {
    const touch = event.touches[0]
    if (start.current && touch) setPulled(Math.max(0, touch.clientY - start.current.y))
  }
  const touchEnd = (event: TouchEvent) => {
    const touch = event.changedTouches[0]
    const from = start.current
    start.current = null
    setPulled(0)
    if (from && touch && swipeCloses(touch.clientX - from.x, touch.clientY - from.y)) onClose()
  }

  return (
    <dialog
      ref={sheet}
      aria-label={t("More")}
      // Escape: the browser closed it; the history step goes too
      onClose={onClose}
      // a tap on the dimmed page behind
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={pulled ? { transform: `translateY(${pulled}px)`, transition: "none" } : undefined}
      className="ui-reset fixed inset-x-0 top-auto bottom-0 m-0 max-h-[85vh] w-full max-w-none rounded-t-[20px] border-0 bg-(--card) p-0 text-(--tx) transition-transform backdrop:bg-black/45"
    >
      <div className="flex max-h-[85vh] flex-col" onTouchStart={touchStart} onTouchMove={touchMove} onTouchEnd={touchEnd} onTouchCancel={() => ((start.current = null), setPulled(0))}>
        <div className="mx-auto mt-2 h-1.5 w-10 flex-none rounded-full bg-(--bd2)" aria-hidden />
        <div className="flex items-center gap-2 px-4 pt-1">
          <div className="mr-auto min-w-0">
            <div className="text-[16px] font-semibold">{t("More")}</div>
            <div className="truncate text-[12px] text-(--tx3)">{email}</div>
          </div>
          <button type="button" aria-label={t("Close")} onClick={onClose} className="grid! h-11 w-11 place-items-center">
            <X size={20} aria-hidden />
          </button>
        </div>
        <div className="px-4 py-2">
          <input type="search" aria-label={t("Search pages")} placeholder={t("Search pages")} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </div>
        <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-3">
          {found.length === 0 && <p className="px-2 text-(--tx3)">{t("No page matches that.")}</p>}
          <Groups found={found} section={section} searching={!!typed.trim()} waiting={waiting} onItem={onGo} />
        </div>
        <div className="border-t border-(--bd) px-3 pt-1 pb-[calc(8px+env(safe-area-inset-bottom))]">
          <button type="button" onClick={onSignOut} className="flex! min-h-11 w-full items-center gap-3 rounded-[10px] px-3! text-[14px] font-medium">
            <LogOut size={18} className="text-(--tx3)" aria-hidden />
            {t("Sign out")}
          </button>
        </div>
      </div>
    </dialog>
  )
}

/** ⌘K or Ctrl+K: type part of a screen's name, press Enter. */
function Quick({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [typed, setTyped] = useState("")
  const [at, setAt] = useState(0)
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])
  const pages = findPages(typed).flatMap((group) => group.pages)
  const go = (key: string) => {
    location.hash = `#/${key}`
    onClose()
  }
  return (
    <dialog
      ref={dialog}
      aria-label={t("Go to a screen")}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="ui-reset enter mx-auto mt-[12vh] w-[min(520px,92vw)] overflow-hidden rounded-[18px] border border-(--bd2) bg-(--card) p-0 text-(--tx) shadow-[0_40px_90px_-30px_rgba(0,0,0,.6)] backdrop:bg-black/45"
    >
      <input
        type="search"
        aria-label={t("Go to a screen")}
        placeholder={t("Go to…")}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value)
          setAt(0)
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") (e.preventDefault(), setAt((n) => Math.min(pages.length - 1, n + 1)))
          if (e.key === "ArrowUp") (e.preventDefault(), setAt((n) => Math.max(0, n - 1)))
          if (e.key === "Enter" && pages[at]) go(pages[at].key)
        }}
        className="rounded-none! border-0! border-b! border-(--bd)! px-4! py-3!"
      />
      <div className="max-h-[50vh] overflow-y-auto p-2">
        {pages.length === 0 && <p className="px-2 text-(--tx3)">{t("No page matches that.")}</p>}
        {pages.map((page, i) => {
          const Icon = ICONS[page.key] ?? Boxes
          return (
            <button key={page.key} type="button" onClick={() => go(page.key)} onPointerMove={() => setAt(i)} className={cn("flex! min-h-10 w-full items-center gap-3 rounded-[10px] px-3! text-left text-[14px] font-medium", i === at && "bg-(--acc2)!")}>
              <Icon size={17} className="text-(--tx3)" aria-hidden />
              <span className="mr-auto">{t(page.label)}</span>
              {page.soon && <span className="text-[12px] text-(--tx3)">{t("soon")}</span>}
            </button>
          )
        })}
      </div>
    </dialog>
  )
}

/** A USB scanner in serial mode: allowed once here, then it connects by itself. Only where the browser can (Chrome, Edge). */
function ScannerButton() {
  const { supported, on } = useScanner()
  if (!supported) return null
  const label = on ? t("Scanner connected") : t("Connect scanner")
  return (
    <button
      type="button"
      onClick={() => !on && void connectScanner()}
      aria-label={label}
      title={on ? t("Scanner connected: scans go into the scan box") : t("Connect a USB scanner that does not type by itself")}
      className={cn("grid! h-9 w-9 flex-none place-items-center rounded-[10px] hover:bg-(--hv)", on ? "text-(--good)" : "text-(--tx3)")}
    >
      <ScanBarcode size={18} aria-hidden />
    </button>
  )
}
