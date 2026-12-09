"use client"
// Live wrappers for the shell's gallery entries that need state or a callback (a server page cannot pass functions to client
// components). Sample data only; dev only.
import { useState } from "react"
import { CategoryDrawer } from "@/shop/shell/CategoryDrawer"
import { NoticeCard } from "@/shop/shell/CookieNotice"
import { MobileBottomNav, type BottomNavItem } from "@/shop/shell/MobileBottomNav"
import type { RecentItem } from "@/shop/shell/recent"
import { RecentRail } from "@/shop/shell/RecentlyViewed"
import type { MenuCategory } from "@/shop/shell/types"
import { Button } from "@/shop/ui/Button"

/** The bottom bar in place (not fixed), whose Categories button opens the real drawer. */
export function BottomNavDemo({ categories, current, bagCount }: { categories: MenuCategory[]; current?: BottomNavItem; bagCount?: number }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <MobileBottomNav
        onCategories={() => setOpen(true)}
        categoriesOpen={open}
        current={current}
        bagCount={bagCount}
        bagHref="#shell-bottom-nav"
        className="relative z-0 w-full max-w-sm overflow-hidden rounded-xl border md:block"
      />
      <CategoryDrawer open={open} onClose={() => setOpen(false)} categories={categories} />
    </>
  )
}

export function DrawerDemo({ categories }: { categories: MenuCategory[] }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="secondary" icon="chevron-right" onClick={() => setOpen(true)}>
        Open the category drawer
      </Button>
      <CategoryDrawer open={open} onClose={() => setOpen(false)} categories={categories} />
    </>
  )
}

export function NoticeDemo() {
  const [done, setDone] = useState(false)
  if (done)
    return (
      <Button variant="quiet" size="sm" onClick={() => setDone(false)}>
        Show the notice again
      </Button>
    )
  return <NoticeCard onOk={() => setDone(true)} className="max-w-md" />
}

export function RecentDemo({ items }: { items: RecentItem[] }) {
  const [list, setList] = useState(items)
  if (list.length === 0)
    return (
      <Button variant="secondary" size="sm" onClick={() => setList(items)}>
        Put the sample products back
      </Button>
    )
  return <RecentRail id="gallery-recent" items={list} onClear={() => setList([])} />
}
