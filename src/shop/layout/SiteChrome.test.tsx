// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PageTitle } from "./PageTitle"
import { SiteFooter } from "./SiteFooter"

const categories = [
  { id: "c1", name: "Rice and grains", handle: "rice" },
  { id: "c2", name: "Eggs", handle: "eggs" },
]
const fullContact = {
  phone: { label: "+675 7000 0000", href: "tel:+67570000000" },
  email: "help@shop.example",
  hours: "Every day, 8 am to 6 pm",
  address: "Sample street, Boroko",
  mapUrl: "https://maps.example/shop",
}

describe("SiteFooter", () => {
  it("is the page's content-info landmark", () => {
    render(<SiteFooter />)
    expect(screen.getByRole("contentinfo")).toBeInTheDocument()
  })

  it("opens with what is true of every order: pay on delivery, track it, where we deliver", () => {
    render(<SiteFooter />)
    const band = screen.getByRole("navigation", { name: "Shopping with Bhuiya" })
    expect(within(band).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/help#help-payment", "/track", "/coverage"])
    expect(within(band).getByRole("link", { name: /Pay when it arrives/ })).toBeInTheDocument()
  })

  it("lists the categories it is given under Shop, then All categories", () => {
    render(<SiteFooter categories={categories} />)
    const shop = screen.getByRole("navigation", { name: "Shop" })
    expect(within(shop).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Rice and grains", "/category/rice"],
      ["Eggs", "/category/eggs"],
      ["All categories", "/category"],
    ])
  })

  it("still links all categories when none could be read", () => {
    render(<SiteFooter />)
    expect(within(screen.getByRole("navigation", { name: "Shop" })).getByRole("link", { name: "All categories" })).toHaveAttribute("href", "/category")
  })

  it("links the help centre, tracking and the delivery area under Help", () => {
    render(<SiteFooter />)
    const help = screen.getByRole("navigation", { name: "Help" })
    expect(within(help).getByRole("link", { name: "Help centre" })).toHaveAttribute("href", "/help")
    expect(within(help).getByRole("link", { name: "Track an order" })).toHaveAttribute("href", "/track")
    expect(within(help).getByRole("link", { name: "Where we deliver" })).toHaveAttribute("href", "/coverage")
  })

  it("with nothing set by the owner, only links to the shop's own pages: no invented phone, e-mail or social accounts", () => {
    render(<SiteFooter />)
    expect(screen.queryByRole("heading", { name: "Contact us" })).not.toBeInTheDocument()
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href") ?? "")
    for (const href of hrefs) expect(href).toMatch(/^(\/(search|track|category|help|coverage|admin)?(#[\w-]+)?|#top)$/)
  })

  it("shows the owner's contact details: a phone to call, an e-mail, the hours, the address and a map", () => {
    render(<SiteFooter contact={fullContact} />)
    const contact = screen.getByRole("region", { name: "Contact us" })
    expect(within(contact).getByRole("link", { name: /\+675 7000 0000/ })).toHaveAttribute("href", "tel:+67570000000")
    expect(within(contact).getByRole("link", { name: /help@shop\.example/ })).toHaveAttribute("href", "mailto:help@shop.example")
    expect(within(contact).getByText("Every day, 8 am to 6 pm")).toBeInTheDocument()
    expect(within(contact).getByText("Sample street, Boroko")).toBeInTheDocument()
    expect(within(contact).getByRole("link", { name: /Open the map/ })).toHaveAttribute("href", "https://maps.example/shop")
  })

  it("shows only the contact lines that are set", () => {
    render(<SiteFooter contact={{ hours: "Mon to Sat" }} />)
    const contact = screen.getByRole("region", { name: "Contact us" })
    expect(within(contact).getByText("Mon to Sat")).toBeInTheDocument()
    expect(within(contact).queryByRole("link")).not.toBeInTheDocument()
  })

  it("links the shop's social accounts that are set, each named for a screen reader", () => {
    render(<SiteFooter socials={[{ network: "facebook", href: "https://facebook.example/shop" }, { network: "tiktok", href: "https://tiktok.example/@shop" }]} />)
    const social = screen.getByRole("list", { name: "Follow Bhuiya" })
    expect(within(social).getAllByRole("link").map((a) => [a.getAttribute("aria-label") ?? a.textContent, a.getAttribute("href")])).toEqual([
      ["Bhuiya on Facebook", "https://facebook.example/shop"],
      ["Bhuiya on TikTok", "https://tiktok.example/@shop"],
    ])
  })

  it("uses the owner's tagline when one is set, else our own", () => {
    const { rerender } = render(<SiteFooter />)
    expect(screen.getByText("Fresh groceries and daily essentials, delivered to your door.")).toBeInTheDocument()
    rerender(<SiteFooter tagline="Your shop, at your door." />)
    expect(screen.getByText("Your shop, at your door.")).toBeInTheDocument()
  })

  it("shows no Legal nav when no legal page is published (the default)", () => {
    const { rerender } = render(<SiteFooter />)
    expect(screen.queryByRole("navigation", { name: "Legal" })).not.toBeInTheDocument()
    rerender(<SiteFooter legalPages={[]} />)
    expect(screen.queryByRole("navigation", { name: "Legal" })).not.toBeInTheDocument()
  })

  it("links only the legal pages it is given, with our own labels, in the order given", () => {
    render(<SiteFooter legalPages={["terms", "delivery-policy"]} />)
    const nav = screen.getByRole("navigation", { name: "Legal" })
    const links = within(nav).getAllByRole("link")
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Terms and conditions", "/pages/terms"],
      ["Delivery policy", "/pages/delivery-policy"],
    ])
    expect(screen.queryByRole("link", { name: "Privacy policy" })).not.toBeInTheDocument()
  })

  it("labels all four known pages", () => {
    render(<SiteFooter legalPages={["terms", "privacy", "returns", "delivery-policy"]} />)
    const nav = screen.getByRole("navigation", { name: "Legal" })
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Terms and conditions", "Privacy policy", "Returns and refunds", "Delivery policy"])
  })

  it("says how to pay in words", () => {
    render(<SiteFooter />)
    expect(within(screen.getByRole("list", { name: "Ways to pay" })).getByText("Cash on delivery")).toBeInTheDocument()
  })

  it("has a back-to-top link inside the footer (never a floating button over the phone's buy bar)", () => {
    render(<SiteFooter />)
    expect(within(screen.getByRole("contentinfo")).getByRole("link", { name: "Back to top" })).toHaveAttribute("href", "#top")
  })

  it("keeps the staff sign-in link", () => {
    render(<SiteFooter />)
    expect(screen.getByRole("link", { name: "Staff sign-in" })).toHaveAttribute("href", "/admin")
  })
})

describe("PageTitle", () => {
  it("is the one h1, the target of the skip link, reachable by script but not in the tab order", () => {
    render(<PageTitle>All products</PageTitle>)
    const title = screen.getByRole("heading", { level: 1, name: "All products" })
    expect(title).toHaveAttribute("id", "content")
    expect(title).toHaveAttribute("tabindex", "-1")
  })
})
