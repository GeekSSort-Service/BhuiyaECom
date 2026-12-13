import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { OwnerPageView } from "./OwnerPageView"

// sample text only: the owner writes the real pages
const sample = "Sample paragraph. The owner writes the real words of this page in the admin. This sentence is here to show how a longer paragraph wraps at a comfortable reading width on a phone and on a wide screen."

const meta = preview.meta({
  title: "Pages/OwnerPageView",
  component: OwnerPageView,
  tags: ["ai-generated"],
  args: {
    timeZone: "Pacific/Port_Moresby",
    page: {
      slug: "terms",
      title: "Sample page title",
      updatedAt: "2026-12-01T02:00:00Z",
      html: `<p>${sample}</p><h2>A first section</h2><p>${sample}</p><p>${sample}</p><h2>A second section</h2><ul><li>Sample point</li><li>Another sample point</li></ul><p>${sample}</p>`,
    },
  },
})

export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 1, name: "Sample page title" })).toBeVisible()
    await expect(canvas.getByText("1 Dec 2026")).toBeVisible()
  },
})

/** No date from the server: the line is left out. */
export const NoDate = meta.story({
  args: { page: { slug: "about", title: "Sample page title", updatedAt: null, html: `<p>${sample}</p>` } },
  play: async ({ canvas }) => {
    await expect(canvas.queryByText(/Last updated/)).not.toBeInTheDocument()
  },
})

/** A very long word (a web address) breaks instead of widening the page. */
export const LongWord = meta.story({
  args: {
    page: { slug: "privacy", title: "Sample page title", updatedAt: null, html: "<h2>Links</h2><p>https://example.com/a/very/long/address/that/would/otherwise/overflow/the/column/on/a/phone</p>" },
  },
})
