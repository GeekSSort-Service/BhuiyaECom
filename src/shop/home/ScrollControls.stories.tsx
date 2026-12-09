import preview from "../../../.storybook/preview"
import { expect, waitFor } from "storybook/test"
import { CarouselControls, RailControls } from "./ScrollControls"

// The controls move a natively scrolling track found by id, so each story brings a small track of its own.
const swatches = ["#FFBE3D", "#9CC8F0", "#E8D2A6", "#F7791F", "#86C94F", "#D29A57"]

function Track({ id, className }: { id: string; className: string }) {
  return (
    <ul id={id} role="list" aria-label="Sample track" tabIndex={0} className={className} style={{ display: "flex", overflowX: "auto", scrollSnapType: "x mandatory" }}>
      {swatches.map((color, i) => (
        <li key={color} style={{ flex: "0 0 100%", scrollSnapAlign: "start", background: color, height: 120, display: "grid", placeItems: "center", color: "#241811", fontWeight: 700 }}>
          Slide {i + 1}
        </li>
      ))}
    </ul>
  )
}

const meta = preview.meta({
  title: "Home/ScrollControls",
  component: CarouselControls,
  args: { trackId: "demo-carousel", count: swatches.length },
  decorators: [
    (Story, { args }) => (
      <div className="relative" style={{ containerType: "inline-size", maxWidth: "44rem", ["--rail-bleed" as string]: "0px" }}>
        <Track id={args.trackId} className="" />
        <Story />
      </div>
    ),
  ],
})

/** Previous/next (they wrap round), one marker per slide, and a polite status. */
export const Carousel = meta.story({
  play: async ({ canvas, userEvent }) => {
    const dot = (n: number) => canvas.getByRole("button", { name: `Go to slide ${n}` })
    await expect(dot(1)).toHaveAttribute("aria-current", "true")
    await userEvent.click(canvas.getByRole("button", { name: "Next slide" }))
    await expect(dot(2)).toHaveAttribute("aria-current", "true")
    await userEvent.click(dot(4))
    await expect(dot(4)).toHaveAttribute("aria-current", "true")
    await userEvent.click(canvas.getByRole("button", { name: "Previous slide" }))
    await expect(dot(3)).toHaveAttribute("aria-current", "true")
  },
})

/** The status line speaks only after the shopper moved the track. */
export const CarouselStatus = meta.story({
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("status")).toBeEmptyDOMElement()
    await userEvent.click(canvas.getByRole("button", { name: "Next slide" }))
    await waitFor(() => expect(canvas.getByRole("status")).toHaveTextContent("2 of 6"))
  },
})

/** Back/more buttons for a row wider than its box; back is off at the start. */
export const Rail = meta.story({
  args: { trackId: "demo-rail" },
  render: ({ trackId }) => (
    <div className="relative" style={{ containerType: "inline-size", maxWidth: "44rem", ["--rail-bleed" as string]: "0px" }}>
      <Track id={trackId} className="" />
      <RailControls trackId={trackId} />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    const prev = await canvas.findByRole("button", { name: "Show previous products" })
    const next = canvas.getByRole("button", { name: "Show more products" })
    await expect(prev).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(next)
    await waitFor(() => expect(canvas.getByRole("button", { name: "Show previous products" })).not.toHaveAttribute("aria-disabled"))
  },
})
