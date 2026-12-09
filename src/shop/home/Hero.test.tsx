// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { Hero } from "./Hero"
import type { Banner } from "./types"

const banner = (n: number, extra: Partial<Banner> = {}): Banner => ({
  id: `b${n}`, title: `Banner ${n}`, image: `http://img.test/b${n}.jpg`, image_mobile: null, link: `/category/c${n}`,
  button_label: null, placement: "slide", ...extra,
})

// The `carousel` guide: a named region with a carousel role description, slides as labelled groups ("2 of 3"), native buttons
// for previous/next and one per slide, and a polite status that stays silent until the shopper moves it.
describe("Hero", () => {
  const scrollTo = vi.fn()
  beforeEach(() => {
    HTMLElement.prototype.scrollTo = scrollTo as unknown as HTMLElement["scrollTo"]
  })
  afterEach(() => scrollTo.mockReset())

  it("shows the brand panel when there are no banners, so the first screen is never empty", () => {
    render(<Hero banners={[]} />)
    expect(screen.queryByRole("region")).toBeNull()
    expect(screen.getByRole("heading", { level: 2, name: "Fresh groceries, delivered to your door" })).toBeInTheDocument()
    expect(screen.getByRole("link", { name: /shop now/i })).toHaveAttribute("href", "#products")
  })

  it("can make the brand headline the page's h1", () => {
    render(<Hero banners={[]} titleAs="h1" />)
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument()
  })

  it("is a named carousel region whose slides say where they are in the set", () => {
    render(<Hero banners={[banner(1), banner(2), banner(3)]} />)
    const region = screen.getByRole("region", { name: "Highlights" })
    expect(region).toHaveAttribute("aria-roledescription", "carousel")
    const slides = within(region).getAllByRole("group").filter((g) => g.getAttribute("aria-roledescription") === "slide")
    expect(slides.map((s) => s.getAttribute("aria-label"))).toEqual(["1 of 3", "2 of 3", "3 of 3"])
  })

  it("loads the first picture at once with high priority and the hidden ones lazily at low priority", () => {
    render(<Hero banners={[banner(1), banner(2)]} />)
    const [first, second] = screen.getAllByRole("img")
    expect(first).toHaveAttribute("fetchpriority", "high")
    expect(first).not.toHaveAttribute("loading")
    expect(second).toHaveAttribute("loading", "lazy")
    expect(second).toHaveAttribute("fetchpriority", "low")
  })

  it("links a slide to its page with the owner's button words, or ours", () => {
    render(<Hero banners={[banner(1, { button_label: "See the sale" }), banner(2)]} />)
    expect(screen.getByRole("link", { name: /Banner 1.*See the sale/ })).toHaveAttribute("href", "/category/c1")
    expect(screen.getByRole("link", { name: /Banner 2.*Shop now/ })).toHaveAttribute("href", "/category/c2")
  })

  it("shows a slide with no link as a picture only", () => {
    render(<Hero banners={[banner(1, { link: null })]} />)
    expect(screen.getByRole("img", { name: "Banner 1" })).toBeInTheDocument()
    expect(screen.queryByRole("link")).toBeNull()
  })

  it("offers the phone picture to narrow screens when there is one", () => {
    render(<Hero banners={[banner(1, { image_mobile: "http://img.test/m1.jpg" })]} />)
    const source = document.querySelector("picture source")
    expect(source).toHaveAttribute("srcset", "http://img.test/m1.jpg")
    expect(source?.getAttribute("media")).toMatch(/max-width/)
  })

  it("leaves out banners with no picture (menu words)", () => {
    render(<Hero banners={[banner(1, { image: "" })]} />)
    expect(screen.queryByRole("region")).toBeNull()
  })

  it("has no controls for a single slide", () => {
    render(<Hero banners={[banner(1)]} />)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("has labelled previous/next buttons and one button per slide, the current one marked", () => {
    render(<Hero banners={[banner(1), banner(2), banner(3)]} />)
    expect(screen.getByRole("button", { name: "Previous slide" })).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Next slide" })).toBeInTheDocument()
    const dots = within(screen.getByRole("group", { name: "Choose a slide" })).getAllByRole("button")
    expect(dots.map((d) => d.getAttribute("aria-label"))).toEqual(["Go to slide 1", "Go to slide 2", "Go to slide 3"])
    expect(dots[0]).toHaveAttribute("aria-current", "true")
    expect(screen.getByRole("status")).toBeEmptyDOMElement()
  })

  it("moves the track, and the marker at once, when a control is pressed; next from the last slide goes back to the first", () => {
    render(<Hero banners={[banner(1), banner(2), banner(3)]} />)
    const dot = (n: number) => screen.getByRole("button", { name: `Go to slide ${n}` })
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }))
    expect(scrollTo).toHaveBeenCalled()
    expect(dot(2)).toHaveAttribute("aria-current", "true")
    expect(dot(1)).not.toHaveAttribute("aria-current")
    fireEvent.click(dot(3))
    expect(dot(3)).toHaveAttribute("aria-current", "true")
    fireEvent.click(screen.getByRole("button", { name: "Next slide" }))
    expect(dot(1)).toHaveAttribute("aria-current", "true")
  })

  it("lists categories beside the carousel when given them", () => {
    render(<Hero banners={[]} categories={[{ id: "a", name: "Fruits", handle: "fruits", imageUrl: null }]} />)
    const nav = screen.getByRole("navigation", { name: "Browse categories" })
    expect(within(nav).getByRole("link", { name: "Fruits" })).toHaveAttribute("href", "/category/fruits")
  })
})
