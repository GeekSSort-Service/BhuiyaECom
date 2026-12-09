// Gallery entries for the shop shell (src/shop/shell): menus, bars, rails, zoom and the small floating pieces, every state
// side by side. Open states of popovers and dialogs are shown by their inside in a frame (an open modal would cover the
// gallery); the real control beside it opens the real thing. Registered in sections.tsx.
import { MegaMenuContent } from "@/shop/shell/MegaMenuContent"
import { BackToTop } from "@/shop/shell/BackToTop"
import { BrandRail } from "@/shop/shell/BrandRail"
import { CategoryBrowser } from "@/shop/shell/CategoryBrowser"
import { CategoryMegaMenu } from "@/shop/shell/CategoryMegaMenu"
import { FloatingHelp } from "@/shop/shell/FloatingHelp"
import { AppBadges, PaymentBadges } from "@/shop/shell/FooterBadges"
import { ProductZoom } from "@/shop/shell/ProductZoom"
import { RailTabs } from "@/shop/shell/RailTabs"
import { toRecent } from "@/shop/shell/recent"
import { RecentRail } from "@/shop/shell/RecentlyViewed"
import { TopBar } from "@/shop/shell/TopBar"
import { sampleImage } from "@/shop/testing/fixtures"
import { shellBrands, shellBrandsNoLogo, shellProducts, shellTree } from "@/shop/testing/shell-fixtures"
import { Group, Sample } from "./basics-actions"
import type { GallerySection } from "./sections"
import { BottomNavDemo, DrawerDemo, NoticeDemo, RecentDemo } from "./shell-demos"

const frame = "rounded-xl border border-line bg-card shadow-card"

export const shellSections: GallerySection[] = [
  {
    id: "shell-mega-menu",
    title: "Category menu (desktop)",
    note: "From 64rem. The button opens the real popover; the frame shows it open on Drinks. Click, keyboard (arrows, Home, End, Right into the links) or a resting pointer chooses a category.",
    render: () => (
      <>
        <CategoryMegaMenu categories={shellTree} id="gallery-mega" />
        <p className="text-sm text-muted lg:hidden">The real button shows from 64rem; phones use the drawer below.</p>
        <div role="region" aria-label="Category menu, open (sample)" tabIndex={0} className="mt-4 overflow-x-auto">
          <div className={`${frame} h-[30rem] min-w-[52rem] overflow-hidden`}>
            <MegaMenuContent categories={shellTree} currentHandle="drinks" />
          </div>
        </div>
      </>
    ),
  },
  {
    id: "shell-drawer",
    title: "Category drawer (phone)",
    note: "A sheet from the start edge with a drill-down list: at the top, one level down, and at the third level. Back puts the focus on the row it came from.",
    render: () => (
      <>
        <DrawerDemo categories={shellTree} />
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <Sample caption="top level">
            <div className={`${frame} w-full max-w-sm p-4`}>
              <CategoryBrowser categories={shellTree.slice(0, 6)} />
            </div>
          </Sample>
          <Sample caption="drilled: Fruit & Vegetables">
            <div className={`${frame} w-full max-w-sm p-4`}>
              <CategoryBrowser categories={shellTree} initialPath={["fruit-and-vegetables"]} />
            </div>
          </Sample>
          <Sample caption="third level: Fresh fruit">
            <div className={`${frame} w-full max-w-sm p-4`}>
              <CategoryBrowser categories={shellTree} initialPath={["fruit-and-vegetables", "fresh-fruit"]} />
            </div>
          </Sample>
        </div>
      </>
    ),
  },
  {
    id: "shell-top-bar",
    title: "Top bar",
    note: "From 48rem, above the header: delivery area, help-line, Track order, Help. Each slot is left out when there is no data.",
    render: () => (
      <div className="grid gap-3">
        <TopBar deliveryArea="Sample area" phone={{ label: "7000 0000", href: "tel:+67570000000" }} />
        <TopBar />
        <p className="text-sm text-muted md:hidden">Hidden on a phone.</p>
      </div>
    ),
  },
  {
    id: "shell-bottom-nav",
    title: "Bottom bar (phone)",
    note: "Fixed at the foot under 48rem (shown in place here). Current page, a bag count, and Categories, which opens the drawer. It slides away while a text field has the focus.",
    render: () => (
      <Group title="Home current; Search current with 3 in the bag; Account with 120 in the bag">
        <BottomNavDemo categories={shellTree} current="home" />
        <BottomNavDemo categories={shellTree} current="search" bagCount={3} />
        <BottomNavDemo categories={shellTree} current="account" bagCount={120} />
      </Group>
    ),
  },
  {
    id: "shell-rail-tabs",
    title: "Product rail with tabs",
    note: "Best sellers / New / Offers: one Tab stop, arrows move; See all follows the chosen tab (Offers has none).",
    render: () => (
      <RailTabs
        id="gallery-tabs"
        title="Popular now"
        tabs={[
          { id: "best", label: "Best sellers", products: shellProducts(8, 0), seeAllHref: "#best" },
          { id: "new", label: "New", products: shellProducts(6, 4), seeAllHref: "#new" },
          { id: "offers", label: "Offers", products: shellProducts(5, 7).map((p) => ({ ...p, wasMinor: p.priceMinor + 300 })) },
        ]}
      />
    ),
  },
  {
    id: "shell-brand-rail",
    title: "Brand rail",
    note: "Logo tiles, and brands with no logo yet (their name in words).",
    render: () => (
      <>
        <BrandRail id="gallery-logos" brands={shellBrands} seeAllHref="#brands" />
        <BrandRail id="gallery-names" title="Brands without a logo" brands={shellBrandsNoLogo} />
      </>
    ),
  },
  {
    id: "shell-recent",
    title: "Recently viewed rail",
    note: "From this browser's storage (bx_recent), newest first; Clear empties it. With nothing seen it renders nothing.",
    render: () => (
      <>
        <RecentDemo items={shellProducts(7, 2).map(toRecent)} />
        <Sample caption="empty: renders nothing (an empty frame follows)">
          <div className="min-h-8 w-64 rounded-md border border-dashed border-line-strong">
            <RecentRail items={[]} />
          </div>
        </Sample>
      </>
    ),
  },
  {
    id: "shell-zoom",
    title: "Product picture zoom",
    note: "Press the picture: a large view that pans both ways (drag, scroll, arrow keys), 1x to 3x. A fine pointer also gets a small hover zoom.",
    render: () => (
      <div className="grid max-w-md gap-2">
        <ProductZoom src={sampleImage("Rice", "#E8D2A6", 600)} largeSrc={sampleImage("Rice", "#E8D2A6", 1200)} alt="Rice sample, 1 kg bag" />
      </div>
    ),
  },
  {
    id: "shell-utilities",
    title: "Notice, help, back to top, footer badges",
    note: "Shown in place; on the shop they float at the bottom end above the phone's bottom bar. Back to top appears after you scroll down.",
    render: () => (
      <>
        <Group title="Storage notice (one OK, not a consent banner)">
          <NoticeDemo />
        </Group>
        <Group title="Floating help and back to top">
          <Sample caption="chat link (new tab)">
            <FloatingHelp href="https://example.com/chat" className="static" />
          </Sample>
          <Sample caption="phone link">
            <FloatingHelp href="tel:+67570000000" label="Call the shop" className="static" />
          </Sample>
          <Sample caption="back to top (after scrolling)">
            <BackToTop className="static" />
          </Sample>
        </Group>
        <Group title="Footer badges (on the espresso footer)">
          <div className="flex flex-wrap items-center gap-6 rounded-xl bg-night p-5">
            <PaymentBadges methods={["Cash on delivery", "Bank transfer"]} />
            <AppBadges apps={[{ store: "Google Play", href: "#apps" }, { store: "App Store", href: "#apps-ios" }]} />
          </div>
        </Group>
      </>
    ),
  },
]
