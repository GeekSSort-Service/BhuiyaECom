import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Badge } from "./Badge"

const meta = preview.meta({
  title: "UI/Badge",
  component: Badge,
  args: { tone: "new" },
})

/** A word and a drawn mark every time, never colour alone. */
export const New = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByText("New")).toBeVisible()
  },
})
export const TopSeller = meta.story({ args: { tone: "top-seller" } })
export const MostPicked = meta.story({ args: { tone: "most-picked" } })
/** The neutral tone has no word of its own: the caller gives it. */
export const Neutral = meta.story({ args: { tone: "neutral", children: "Local" } })
