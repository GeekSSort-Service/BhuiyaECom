// @vitest-environment jsdom
import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import { ProductImage } from "./ProductImage"

describe("ProductImage", () => {
  it("keeps its room while loading: a width and height, loaded lazily and decoded off the main thread", () => {
    render(<ProductImage src="https://img.test/rice.jpg" alt="Rice 1kg" />)
    const img = screen.getByRole("img", { name: "Rice 1kg" })
    expect(img).toHaveAttribute("width", "400")
    expect(img).toHaveAttribute("height", "400")
    expect(img).toHaveAttribute("loading", "lazy")
    expect(img).toHaveAttribute("decoding", "async")
    expect(img).not.toHaveAttribute("fetchpriority")
  })

  it("takes a size for bigger or smaller pictures", () => {
    render(<ProductImage src="https://img.test/rice.jpg" alt="Rice" size={800} />)
    expect(screen.getByRole("img")).toHaveAttribute("width", "800")
  })

  it("loads at once and first when it is a priority picture (never lazy)", () => {
    render(<ProductImage src="https://img.test/rice.jpg" alt="Rice" priority />)
    const img = screen.getByRole("img")
    expect(img).toHaveAttribute("fetchpriority", "high")
    expect(img).not.toHaveAttribute("loading")
  })

  it("shows the tinted frame with the drawn bag, hidden from screen readers, when there is no picture", () => {
    const { container } = render(<ProductImage src={null} alt="Rice" />)
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    expect(container.querySelector(".media")).toHaveAttribute("aria-hidden", "true")
  })
})
