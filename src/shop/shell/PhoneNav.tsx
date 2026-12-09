"use client"
// The phone's navigation in one island, for the shop layout to mount once: the bottom bar and the category drawer it opens.
// The drawer is a modal <dialog>, so closing it puts the focus back on the Categories button.
import { useState } from "react"
import { CategoryDrawer } from "./CategoryDrawer"
import { MobileBottomNav, type BottomNavItem } from "./MobileBottomNav"
import type { MenuCategory } from "./types"

type Props = { categories: MenuCategory[]; current?: BottomNavItem; bagCount?: number; bagHref?: string }

export function PhoneNav({ categories, current, bagCount, bagHref }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <MobileBottomNav onCategories={() => setOpen(true)} categoriesOpen={open} current={current} bagCount={bagCount} bagHref={bagHref} />
      <CategoryDrawer open={open} onClose={() => setOpen(false)} categories={categories} />
    </>
  )
}
