import preview from "../../../.storybook/preview"
import { expect, waitFor } from "storybook/test"
import { sampleImage } from "@/shop/testing/fixtures"
import { ProductZoom } from "./ProductZoom"

// A product picture that opens large: a modal sheet with a pan box and 1x to 3x zoom buttons.
const meta = preview.meta({
  title: "Shell/ProductZoom",
  component: ProductZoom,
  args: { src: sampleImage("Rice", "#E8D2A6", 600), largeSrc: sampleImage("Rice", "#E8D2A6", 1200), alt: "Rice sample, 1 kg bag" },
  decorators: [
    (Story) => (
      <div className="grid max-w-md gap-2 p-4">
        <Story />
      </div>
    ),
  ],
})

export const Default = meta.story({
  play: async ({ canvas }) => {
    const button = canvas.getByRole("button", { name: "Rice sample, 1 kg bag (enlarge picture)" })
    await expect(button).toHaveAttribute("aria-haspopup", "dialog")
    await expect(canvas.getByRole("img", { name: "Rice sample, 1 kg bag" })).toBeVisible()
  },
})

/** Without a bigger file, the zoomed view uses the same picture. */
export const WithoutLargePicture = meta.story({
  args: { largeSrc: null },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /enlarge picture/ }))
    const dialog = await canvas.findByRole("dialog", { name: "Rice sample, 1 kg bag" })
    await expect(dialog.querySelector("[data-zoom] img")).toHaveAttribute("src", sampleImage("Rice", "#E8D2A6", 600))
  },
})

/** Opens the large view: a box that pans both ways, at 1x. */
export const Open = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /enlarge picture/ }))
    const dialog = await canvas.findByRole("dialog", { name: "Rice sample, 1 kg bag" })
    await expect(dialog).toHaveAttribute("data-side", "center")
    const pan = canvas.getByRole("group", { name: "Picture, drag or scroll to look around" })
    await expect(pan).toHaveAttribute("tabindex", "0")
    await expect(pan).toHaveAttribute("data-zoom", "1")
    await expect(canvas.getByRole("status")).toHaveTextContent("Zoom 1x")
    await expect(canvas.getByRole("button", { name: "Zoom out" })).toHaveAttribute("aria-disabled", "true")
  },
})

/** Zoom in to 3x with the buttons (aria-disabled at the ends, so the focus stays), then back out. */
export const ZoomedIn = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /enlarge picture/ }))
    await canvas.findByRole("dialog", { name: "Rice sample, 1 kg bag" })
    const pan = canvas.getByRole("group", { name: "Picture, drag or scroll to look around" })
    const zoomIn = canvas.getByRole("button", { name: "Zoom in" })
    await userEvent.click(zoomIn)
    await userEvent.click(zoomIn)
    await expect(pan).toHaveAttribute("data-zoom", "3")
    await expect(zoomIn).toHaveAttribute("aria-disabled", "true")
    await userEvent.click(zoomIn)
    await expect(pan).toHaveAttribute("data-zoom", "3")
    await userEvent.click(canvas.getByRole("button", { name: "Zoom out" }))
    await expect(pan).toHaveAttribute("data-zoom", "2")
    await expect(canvas.getByRole("status")).toHaveTextContent("Zoom 2x")
  },
})

/** A tap on the large picture steps the zoom, and wraps back to 1x after 3x. */
export const TapToZoom = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /enlarge picture/ }))
    await canvas.findByRole("dialog", { name: "Rice sample, 1 kg bag" })
    const pan = canvas.getByRole("group", { name: "Picture, drag or scroll to look around" })
    const large = () => pan.querySelector("img") as HTMLImageElement
    await userEvent.click(large())
    await expect(pan).toHaveAttribute("data-zoom", "2")
    await userEvent.click(large())
    await userEvent.click(large())
    await expect(pan).toHaveAttribute("data-zoom", "1")
  },
})

/** The close button ends it, and the zoom starts again at 1x the next time. */
export const CloseAndReopen = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: /enlarge picture/ }))
    const dialog = await canvas.findByRole("dialog", { name: "Rice sample, 1 kg bag" })
    await userEvent.click(canvas.getByRole("button", { name: "Zoom in" }))
    await userEvent.click(canvas.getByRole("button", { name: "Close" }))
    await waitFor(() => expect(dialog).not.toBeVisible())
    await userEvent.click(canvas.getByRole("button", { name: /enlarge picture/ }))
    await waitFor(() => expect(canvas.getByRole("status")).toHaveTextContent("Zoom 1x"))
  },
})
