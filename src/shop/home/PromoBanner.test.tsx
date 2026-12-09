// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { PromoBanner } from "./PromoBanner"
import type { Banner } from "./types"

const banner: Banner = {
  id: "b1", title: "Half price on rice this week", image: "http://img.test/wide.jpg", image_mobile: null, link: "/category/rice",
  button_label: null, placement: "strip",
}

describe("PromoBanner", () => {
  it("shows nothing without a banner, or with one that has no picture", () => {
    expect(render(<PromoBanner banner={null} />).container).toBeEmptyDOMElement()
    expect(render(<PromoBanner banner={{ ...banner, image: "" }} />).container).toBeEmptyDOMElement()
  })

  it("is a picture link whose words are the banner title, loaded lazily", () => {
    render(<PromoBanner banner={banner} />)
    const img = screen.getByRole("img", { name: "Half price on rice this week" })
    expect(img).toHaveAttribute("loading", "lazy")
    expect(img.closest("a")).toHaveAttribute("href", "/category/rice")
  })

  it("is a plain picture when the banner has no link, with the phone picture for narrow screens", () => {
    render(<PromoBanner banner={{ ...banner, link: null, image_mobile: "http://img.test/m.jpg" }} />)
    expect(screen.queryByRole("link")).toBeNull()
    expect(document.querySelector("picture source")).toHaveAttribute("srcset", "http://img.test/m.jpg")
  })
})
