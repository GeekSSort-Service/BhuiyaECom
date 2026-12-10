import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { LocationPanel, type LocationStatus } from "./LocationPanel"

const meta = preview.meta({
  title: "Location/LocationPanel",
  component: LocationPanel,
  tags: ["ai-generated"],
  args: { area: null, status: null, onUseLocation: fn(), onChoose: fn(), prices: { pom: 750, png: 1500 }, currencyCode: "pgk" },
  render: (args) => (
    <div className="w-full max-w-sm">
      <LocationPanel {...args} />
    </div>
  ),
})

const says =
  (words: RegExp) =>
  async ({ canvas }: { canvas: { getByRole: (role: "status") => HTMLElement } }) => {
    await expect(canvas.getByRole("status")).toHaveTextContent(words)
  }

/** Nothing asked and nothing chosen. */
export const Unset = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Use my location" }))
    await expect(args.onUseLocation).toHaveBeenCalled()
    await userEvent.click(canvas.getByRole("radio", { name: /Rest of PNG/ }))
    await expect(args.onChoose).toHaveBeenCalledWith("png")
  },
})

export const Locating = meta.story({
  args: { status: "locating" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Use my location" })).toHaveAttribute("aria-busy", "true")
  },
})

export const FoundPortMoresby = meta.story({ args: { status: "pom", area: "pom" }, play: says(/Set to Port Moresby/) })
export const FoundRestOfPng = meta.story({ args: { status: "png", area: "png" }, play: says(/Set to Rest of PNG/) })
export const OutsidePng = meta.story({ args: { status: "outside" }, play: says(/only in Papua New Guinea/) })
export const TooRough = meta.story({ args: { status: "inaccurate" }, play: says(/not exact enough/) })
export const Denied = meta.story({ args: { status: "denied" }, play: says(/blocked/) })
export const Unavailable = meta.story({ args: { status: "unavailable" }, play: says(/could not be found/) })
export const TimedOut = meta.story({ args: { status: "timeout" }, play: says(/took too long/) })
export const InsecurePage = meta.story({ args: { status: "insecure" }, play: says(/secure \(https\)/) })
