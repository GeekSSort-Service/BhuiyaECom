import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { LegalLinks } from "./LegalLinks"

const meta = preview.meta({
  title: "Checkout/LegalLinks",
  component: LegalLinks,
  tags: ["ai-generated"],
  args: { published: ["terms", "privacy"] },
  decorators: [(Story) => <div className="w-full max-w-md"><Story /></div>],
})

export const BothPublished = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "Terms and conditions" })).toHaveAttribute("href", "/pages/terms")
    await expect(canvas.getByRole("link", { name: "Privacy policy" })).toHaveAttribute("href", "/pages/privacy")
  },
})

export const OnlyTerms = meta.story({ args: { published: ["terms"] } })

/** Nothing published: nothing shown. */
export const NonePublished = meta.story({
  args: { published: [] },
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector("a")).toBeNull()
  },
})
