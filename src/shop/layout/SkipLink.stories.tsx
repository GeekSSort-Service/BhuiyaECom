import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { SkipLink } from "./SkipLink"

const meta = preview.meta({ component: SkipLink, tags: ["ai-generated"] })

/** Hidden above the window until the keyboard reaches it; then it drops in at the top-left. */
export const Focused = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.tab()
    const link = canvas.getByRole("link", { name: "Skip to content" })
    await expect(link).toHaveFocus()
    await expect(link).toBeVisible()
  },
})
