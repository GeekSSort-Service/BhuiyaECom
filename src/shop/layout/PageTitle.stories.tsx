import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { PageTitle } from "./PageTitle"

const meta = preview.meta({
  title: "Layout/PageTitle",
  component: PageTitle,
  args: { children: "Fresh fruit" },
})

/** The page's one h1, where the skip link lands. */
export const Default = meta.story({
  play: async ({ canvas }) => {
    const title = canvas.getByRole("heading", { level: 1, name: "Fresh fruit" })
    await expect(title).toHaveAttribute("id", "content")
    await expect(title).toHaveAttribute("tabindex", "-1")
  },
})
export const LongTitle = meta.story({ args: { children: "Everything you need for a family dinner, from the market to your door" } })
