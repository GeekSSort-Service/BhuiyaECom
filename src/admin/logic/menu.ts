// The side menu, the phone's tab bar and the More sheet read from this one list. Every link of the old admin is here
// (spec/08 §1.3), but ordered by how often a shop needs it: the everyday pages on top, the rest in two groups that are
// folded until opened (they open by themselves when the page shown is in them, and the menu search finds every page).
// A page with `soon` is not built yet; its pass is in PHASE-2.md.

import { words } from "../lang"

const shell = words("shell")

export type Soon = { pass: string; will: string; needs?: string }
export type Page = { key: string; label: string; soon?: Soon }
/** `folded`: closed until the owner opens it (then remembered in this browser). */
export type Group = { label: string; pages: Page[]; folded?: boolean }

// kept for the next screen that is listed before it is built
export const soon = (key: string, label: string, pass: string, will: string, needs?: string): Page => ({ key, label, soon: { pass, will, needs } })

const GROUPS: Group[] = [
  {
    label: "Every day",
    pages: [
      { key: "dashboard", label: "Dashboard" },
      { key: "orders", label: "Orders" },
      { key: "counter", label: "Counter sale" },
      { key: "products", label: "Products" },
      { key: "categories", label: "Categories" },
      { key: "stock", label: "Inventory" },
      { key: "customers", label: "Customers" },
    ],
  },
  {
    label: "Running the shop",
    pages: [
      { key: "purchases", label: "Purchases" },
      { key: "expenses", label: "Expenses" },
      { key: "reports", label: "Reports" },
      { key: "support", label: "Support" },
      { key: "reminders", label: "Reminders" },
      { key: "settings", label: "Settings" },
    ],
  },
  {
    label: "Website and marketing",
    folded: true,
    pages: [
      { key: "collections", label: "Collections" },
      { key: "discounts", label: "Discount codes" },
      { key: "reviews", label: "Reviews" },
      { key: "loyalty", label: "Loyalty" },
      { key: "ads", label: "Ads" },
      { key: "banners", label: "Banners" },
      { key: "popups", label: "Popups" },
      { key: "blog", label: "Blog" },
      { key: "emails", label: "E-mails" },
    ],
  },
  {
    label: "More pages",
    folded: true,
    pages: [
      { key: "import", label: "Import products" },
      { key: "bundles", label: "Bundles" },
      { key: "tax", label: "Tax" },
      { key: "history", label: "History" },
      { key: "couriers", label: "Courier settings" },
    ],
  },
]

/** Screens reached from inside another, not listed in the menu. */
const INNER: Record<string, string> = { "all-orders": "Orders", "counter-sales": "Earlier sales", "settings/delivery": "Delivery charges", "settings/staff": "Staff" }

/** The screens with their own tab on a phone; the rest are under More. */
export const TABS = ["dashboard", "orders", "stock", "products"]

export const groups = () => GROUPS

/** What a login may open: the owner everything, a cashier only the till (spec/08 §1.6; the server holds the same rule). */
export const groupsFor = (role: string): Group[] => (role === "owner" ? GROUPS : [{ label: "Every day", pages: [{ key: "counter", label: "Counter sale" }] }])

const section = (path: string) => path.split("/")[0] ?? ""

export const pageFor = (path: string): Page | null => GROUPS.flatMap((group) => group.pages).find((page) => page.key === section(path)) ?? null

export const titleFor = (path: string): string => INNER[path] ?? pageFor(path)?.label ?? "Page not found"

export const activeTab = (path: string) => (TABS.includes(section(path)) ? section(path) : "more")

/** By the English name or, in Bangla, by the Bangla one too. The labels stay English here; the shell shows them translated. */
export function findPages(typed: string): Group[] {
  const wanted = typed.trim().toLowerCase()
  const matches = (page: Page) => page.label.toLowerCase().includes(wanted) || shell(page.label).toLowerCase().includes(wanted)
  return GROUPS.map((group) => ({ ...group, pages: group.pages.filter(matches) })).filter(
    (group) => group.pages.length > 0,
  )
}

/** Whether a group shows its pages: an unfolded group always; a folded one when opened, when it holds the page shown,
 * or while the menu is being searched (search shows every match). */
export const groupOpen = (group: Group, opened: ReadonlySet<string>, section: string, searching: boolean): boolean =>
  !group.folded || searching || opened.has(group.label) || group.pages.some((page) => page.key === section)

/** A downward swipe that closes a sheet from the bottom: far enough down, more down than sideways. */
export const swipeCloses = (dx: number, dy: number): boolean => dy > 80 && dy > Math.abs(dx) * 2
