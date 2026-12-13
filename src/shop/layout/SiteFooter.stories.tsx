import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { SiteFooter } from "./SiteFooter"

const meta = preview.meta({
  title: "Layout/SiteFooter",
  component: SiteFooter,
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen" },
})

const categories = [
  { id: "c1", name: "Rice and grains", handle: "rice" },
  { id: "c2", name: "Fruit and vegetables", handle: "fruit-veg" },
  { id: "c3", name: "Eggs", handle: "eggs" },
  { id: "c4", name: "Bread and bakery", handle: "bread" },
  { id: "c5", name: "Drinks", handle: "drinks" },
  { id: "c6", name: "Household", handle: "household" },
]
const fullContact = {
  phone: { label: "+675 7000 0000", href: "tel:+67570000000" },
  email: "help@shop.example",
  hours: "Every day, 8 am to 6 pm",
  address: "Sample street, Boroko",
  mapUrl: "https://maps.example/shop",
}
const socials = [
  { network: "facebook", href: "https://facebook.example/shop" },
  { network: "instagram", href: "https://instagram.example/shop" },
  { network: "youtube", href: "https://youtube.example/shop" },
  { network: "tiktok", href: "https://tiktok.example/@shop" },
] as const
const allLegal = ["terms", "privacy", "returns", "delivery-policy"] as const
const phone = { viewport: { value: "mobile2", isRotated: false } }

// What the shop shows today: the owner has set no contact details, no legal page is published.
export const Default = meta.story({
  args: { categories },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("contentinfo")).toBeInTheDocument()
    await expect(canvas.getByRole("link", { name: "Staff sign-in" })).toHaveAttribute("href", "/admin")
    await expect(canvas.getByRole("link", { name: "Help centre" })).toHaveAttribute("href", "/help")
    await expect(canvas.getByRole("link", { name: "Rice and grains" })).toHaveAttribute("href", "/category/rice")
    await expect(canvas.queryByRole("region", { name: "Contact us" })).toBeNull()
    await expect(canvas.queryByRole("navigation", { name: "Legal" })).toBeNull()
  },
})

// The categories could not be read: Shop still links all categories.
export const NoCategories = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "All categories" })).toHaveAttribute("href", "/category")
  },
})

// Everything the owner can set: phone, e-mail, hours, address with a map, four social accounts, a tagline, all legal pages.
export const FullContact = meta.story({
  args: { categories, contact: fullContact, socials: [...socials], legalPages: [...allLegal], tagline: "Your Bhuiya shop, at your door." },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: /\+675 7000 0000/ })).toHaveAttribute("href", "tel:+67570000000")
    await expect(canvas.getByRole("link", { name: "Bhuiya on Instagram" })).toHaveAttribute("href", "https://instagram.example/shop")
  },
})

// Only some details are set: only those lines show.
export const SomeContact = meta.story({
  args: { categories, contact: { hours: "Mon to Sat, 8 am to 6 pm" }, socials: [{ network: "facebook", href: "https://facebook.example/shop" }] },
})

// The owner's legal pages that are published: a Legal column.
export const WithLegalLinks = meta.story({
  args: { categories, legalPages: [...allLegal] },
  play: async ({ canvas }) => {
    const legal = canvas.getByRole("navigation", { name: "Legal" })
    await expect(legal.querySelectorAll("a")).toHaveLength(4)
    await expect(canvas.getByRole("link", { name: "Terms and conditions" })).toHaveAttribute("href", "/pages/terms")
    await expect(canvas.getByRole("link", { name: "Delivery policy" })).toHaveAttribute("href", "/pages/delivery-policy")
  },
})

export const OneLegalLink = meta.story({
  args: { categories, legalPages: ["privacy"] },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation", { name: "Legal" })).toBeInTheDocument()
    await expect(canvas.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/pages/privacy")
    await expect(canvas.queryByRole("link", { name: "Terms and conditions" })).toBeNull()
  },
})

export const Phone = meta.story({ args: { categories }, globals: phone })

export const PhoneFullContact = meta.story({ args: { categories, contact: fullContact, socials: [...socials], legalPages: [...allLegal] }, globals: phone })

// Long names from the owner wrap inside their column; nothing runs off the screen.
export const LongText = meta.story({
  args: {
    categories: [
      { id: "l1", name: "Fresh fruit, vegetables and herbs from the highlands", handle: "fresh" },
      { id: "l2", name: "Baby care, nappies, wipes and formula", handle: "baby" },
      { id: "l3", name: "Supercalifragilisticexpialidociousproducts", handle: "long-word" },
    ],
    contact: {
      email: "customer.service.and.orders@a-very-long-shop-domain.example",
      hours: "Monday to Saturday 7 am to 9 pm, Sunday and public holidays 8 am to 6 pm",
      address: "Section 123, Allotment 45, Sample Highway, behind the market, Gordons, National Capital District",
    },
    tagline: "Fresh groceries, household goods and daily essentials for every family, delivered to your door.",
  },
  globals: phone,
  play: async ({ canvasElement }) => {
    const footer = canvasElement.querySelector("footer")
    await expect(footer).not.toBeNull()
    // the wordmark is cut on purpose (overflow: clip); the page itself must not scroll sideways
    await expect(canvasElement.ownerDocument.documentElement.scrollWidth).toBeLessThanOrEqual(canvasElement.ownerDocument.documentElement.clientWidth)
  },
})
