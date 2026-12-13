import { useEffect, useState } from "react"
import { get, post, SIGNED_OUT, token, type Schemas } from "./api"
import { Ads } from "./screens/Ads"
import { Blog } from "./screens/Blog"
import { Counter } from "./screens/Counter"
import { ReceiptHost } from "./screens/Receipt"
import { BlogPost } from "./screens/BlogPost"
import { Banners } from "./screens/Banners"
import { Categories } from "./screens/Categories"
import { Collections } from "./screens/Collections"
import { Couriers } from "./screens/Couriers"
import { Customers } from "./screens/Customers"
import { Dashboard } from "./screens/Dashboard"
import { Emails } from "./screens/Emails"
import { Discounts } from "./screens/Discounts"
import { Loyalty } from "./screens/Loyalty"
import { Expenses } from "./screens/Expenses"
import { History } from "./screens/History"
import { PastSales } from "./screens/PastSales"
import { Bundles } from "./screens/Bundles"
import { Import } from "./screens/Import"
import { Inventory } from "./screens/Inventory"
import { Waiting } from "./screens/Waiting"
import { SizeGuides } from "./screens/SizeGuides"
import { Login } from "./screens/Login"
import { NotBuilt } from "./screens/NotBuilt"
import { OrderPage } from "./screens/OrderPage"
import { Popups } from "./screens/Popups"
import { PrintHost } from "./screens/Print"
import { orderTab, Orders } from "./screens/Orders"
import { NewOrder } from "./screens/NewOrder"
import { ProductForm } from "./screens/ProductForm"
import { Products } from "./screens/Products"
import { Purchases } from "./screens/Purchases"
import { Reports } from "./screens/Reports"
import { Reviews } from "./screens/Reviews"
import { Settings } from "./screens/Settings"
import { Reminders } from "./screens/Reminders"
import { Support, supportTab } from "./screens/Support"
import { Tax } from "./screens/Tax"
import { Shell } from "./Shell"
import { cn } from "./lib/utils"
import { Toaster } from "./components/ui/kit"
import { pageFor } from "./logic/menu"
import { t, useLang } from "./lang"
import { useShopLanguage } from "./lang/sync"
import { useShopColour } from "./logic/colour-sync"

const where = () => location.hash.replace(/^#\/?/, "") || "dashboard"

/** Sends an old address on to where that screen is now, without leaving the old one in the Back history. */
function MovedTo({ hash }: { hash: string }) {
  useEffect(() => {
    location.replace(hash)
  }, [hash])
  return null
}

export function App() {
  // every screen draws again in the other language when it changes (no screen is memoised, so nothing is missed)
  useLang()
  const [me, setMe] = useState<Schemas["Staff"] | null>(null)
  useShopLanguage(!!me)
  useShopColour(!!me)
  const [shopName, setShopName] = useState<string | null>(null)
  // the shop's name, in the menu and on the browser tab
  useEffect(() => {
    if (!me) return
    get<Schemas["ShopSettings"]>("/admin/settings")
      .then((shop) => setShopName(shop.shop_name ?? null))
      .catch(() => {})
  }, [me])
  useEffect(() => {
    document.title = shopName ? `${shopName} · admin` : "Shop admin"
  }, [shopName])
  const [checking, setChecking] = useState(() => !!token.get())
  const [path, setPath] = useState(where)

  useEffect(() => {
    const moved = () => setPath(where())
    const out = () => setMe(null)
    window.addEventListener("hashchange", moved)
    window.addEventListener(SIGNED_OUT, out)
    return () => {
      window.removeEventListener("hashchange", moved)
      window.removeEventListener(SIGNED_OUT, out)
    }
  }, [])

  useEffect(() => {
    if (!token.get()) return
    get<Schemas["Me"]>("/admin/me")
      .then((answer) => setMe(answer.staff))
      .catch(() => {})
      .finally(() => setChecking(false))
  }, [])

  // a cashier has only the till: any other address leads there
  useEffect(() => {
    if (me && me.role !== "owner" && !path.startsWith("counter")) location.replace("#/counter")
  }, [me, path])

  if (checking) return <p className="page">{t("Loading…")}</p>
  if (!me) return <Login onIn={setMe} />

  const signOut = async () => {
    await post("/admin/logout").catch(() => {})
    token.clear()
    setMe(null)
  }
  const [route = "", search] = path.split("?")
  const [section = "", id] = route.split("/")

  const screen = () => {
    switch (section) {
      case "dashboard":
        return <Dashboard name={me.name} />
      // the old address of the second list
      case "orders":
      case "all-orders":
        return id === "new" ? <NewOrder /> : id ? <OrderPage key={id} id={id} /> : <Orders key={search ?? ""} start={section === "all-orders" ? "" : orderTab(new URLSearchParams(search).get("status"))} />
      case "products":
        return id ? <ProductForm key={id} id={id === "new" ? null : id} /> : <Products />
      case "categories":
        return id === "size-guides" ? <SizeGuides /> : <Categories />
      case "collections":
        return <Collections />
      case "import":
        return <Import />
      case "bundles":
        return <Bundles />
      case "stock":
        return id === "waiting" ? <Waiting /> : <Inventory key={search ?? ""} start={new URLSearchParams(search).get("status")} />
      case "purchases":
        return <Purchases />
      case "customers":
        return <Customers />
      case "expenses":
        return <Expenses />
      case "settings":
        return <Settings key={id ?? ""} me={me} section={id} onShopNamed={setShopName} onSignedOut={signOut} />
      case "reports":
        return <Reports />
      case "tax":
        return <Tax />
      case "couriers":
        return <Couriers />
      case "discounts":
        return <Discounts />
      case "ads":
        return <Ads />
      case "history":
        return <History />
      case "banners":
        return <Banners />
      case "popups":
        return <Popups />
      case "loyalty":
        return <Loyalty />
      case "counter":
        return <Counter key={search ?? ""} me={me} start={new URLSearchParams(search).has("dues") ? "dues" : null} returning={new URLSearchParams(search).get("return")} />
      case "counter-sales":
        return <PastSales />
      case "reviews":
        return <Reviews />
      case "support":
        return <Support key={search ?? ""} start={supportTab(new URLSearchParams(search).get("tab"))} />
      case "reminders":
        return <Reminders />
      case "emails":
        return <Emails />
      case "blog":
        return id ? <BlogPost key={id} id={id === "new" ? null : id} /> : <Blog />
      case "shop-settings":
        // the old addresses: the same sections now live in Settings
        return <MovedTo hash={`#/settings/${id ?? ""}`} />
      default:
        return <NotBuilt page={pageFor(section)} />
    }
  }

  return (
    <Shell path={route} me={me} shopName={shopName} onSignOut={signOut}>
      <Toaster />
      <PrintHost />
      <ReceiptHost />
      <div className={cn("page", (me.role !== "owner" || ["dashboard", "stock", "counter", "counter-sales", "orders", "all-orders"].includes(section)) && "wide")}>
        {/* a cashier has the till and nothing else (the server refuses the rest anyway) */}
        {me.role !== "owner" ? <Counter me={me} /> : screen()}
      </div>
    </Shell>
  )
}
