import { describe, expect, it } from "vitest"
import { activeTab, findPages, groupOpen, groups, groupsFor, pageFor, swipeCloses, titleFor } from "./menu"

describe("the menu", () => {
  it("puts the everyday pages on top and folds the rarely used ones", () => {
    expect(groups().map((group) => [group.label, !!group.folded, group.pages.map((page) => page.label)])).toEqual([
      ["Every day", false, ["Dashboard", "Orders", "Counter sale", "Products", "Categories", "Inventory", "Customers"]],
      ["Running the shop", false, ["Purchases", "Expenses", "Reports", "Support", "Reminders", "Settings"]],
      ["Website and marketing", true, ["Collections", "Discount codes", "Reviews", "Loyalty", "Ads", "Banners", "Popups", "Blog", "E-mails"]],
      ["More pages", true, ["Import products", "Bundles", "Tax", "History", "Courier settings"]],
    ])
  })

  it("still has every link of the old admin's side menu", () => {
    expect(groups().flatMap((group) => group.pages.map((page) => page.key)).sort()).toEqual(
      ["ads", "banners", "blog", "bundles", "categories", "collections", "counter", "couriers", "customers", "dashboard", "discounts", "emails", "expenses", "history", "import", "loyalty", "orders", "popups", "products", "purchases", "reminders", "reports", "reviews", "settings", "stock", "support", "tax"],
    )
  })

  it("opens a folded group when asked, when it holds the page shown, or while searching", () => {
    const [everyDay, , website] = groups()
    if (!everyDay || !website) throw new Error("groups missing")
    const none = new Set<string>()
    expect(groupOpen(everyDay, none, "dashboard", false)).toBe(true)
    expect(groupOpen(website, none, "dashboard", false)).toBe(false)
    expect(groupOpen(website, new Set(["Website and marketing"]), "dashboard", false)).toBe(true)
    expect(groupOpen(website, none, "blog", false)).toBe(true)
    expect(groupOpen(website, none, "dashboard", true)).toBe(true)
  })

  it("closes the More sheet on a clear swipe down only", () => {
    expect(swipeCloses(0, 120)).toBe(true)
    expect(swipeCloses(10, 40)).toBe(false)
    expect(swipeCloses(100, 90)).toBe(false)
    expect(swipeCloses(0, -150)).toBe(false)
  })

  it("says which screens work, and for the others what they will do and in which pass", () => {
    const pages = groups().flatMap((group) => group.pages)
    expect(pages.filter((page) => !page.soon).map((page) => page.key)).toHaveLength(27)
    for (const page of pages.filter((p) => p.soon)) {
      expect(page.soon?.pass, page.key).toMatch(/^[B-J]$/)
      expect(page.soon?.will.length, page.key).toBeGreaterThan(20)
    }
    expect(new Set(pages.map((page) => page.key)).size).toBe(pages.length)
  })

  it("shows a cashier only the till", () => {
    expect(groupsFor("cashier").flatMap((group) => group.pages.map((page) => page.key))).toEqual(["counter"])
    expect(groupsFor("owner")).toEqual(groups())
  })

  it("names the screen that is open, and its inner screens", () => {
    expect(titleFor("dashboard")).toBe("Dashboard")
    expect(titleFor("orders")).toBe("Orders")
    // the old address of the second list still works
    expect(titleFor("all-orders")).toBe("Orders")
    expect(titleFor("products/new")).toBe("Products")
    // Shop settings became sections of Settings
    expect(titleFor("settings/delivery")).toBe("Delivery charges")
    expect(titleFor("settings/staff")).toBe("Staff")
    expect(titleFor("settings/appearance")).toBe("Settings")
    expect(titleFor("counter")).toBe("Counter sale")
    // opened from the till, not in the menu
    expect(titleFor("counter-sales")).toBe("Earlier sales")
    expect(titleFor("nothing-like-this")).toBe("Page not found")
    expect(pageFor("nothing-like-this")).toBeNull()
  })

  it("marks a phone tab, or More when the screen has no tab", () => {
    expect(activeTab("dashboard")).toBe("dashboard")
    expect(activeTab("products/abc")).toBe("products")
    expect(activeTab("stock")).toBe("stock")
    expect(activeTab("settings/delivery")).toBe("more")
  })

  it("finds pages by any part of their name, leaving empty groups out", () => {
    expect(findPages("cour")).toEqual([{ label: "More pages", folded: true, pages: [expect.objectContaining({ key: "couriers" })] }])
    expect(findPages("zzz")).toEqual([])
    expect(findPages("  ").flatMap((group) => group.pages)).toHaveLength(27)
  })
})
