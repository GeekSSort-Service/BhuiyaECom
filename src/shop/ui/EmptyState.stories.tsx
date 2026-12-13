import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./Button"
import { EmptyState } from "./EmptyState"

const meta = preview.meta({
  title: "UI/EmptyState",
  component: EmptyState,
  args: { title: "Your bag is empty", text: "Fresh fruit, rice and everyday things are a tap away." },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
})

/** The drawn bag (default), a line of help, a way on. */
export const WithAction = meta.story({
  args: { action: <Button href="#empty-and-loading">Start shopping</Button> },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Your bag is empty")).toBeVisible()
    await expect(canvas.getByRole("link", { name: "Start shopping" })).toBeVisible()
  },
})
/** An icon in the disc instead of the bag. */
export const WithIcon = meta.story({ args: { icon: "search", title: "No products found", text: "Check the spelling or try fewer words." } })
export const TitleOnly = meta.story({ args: { text: undefined } })
