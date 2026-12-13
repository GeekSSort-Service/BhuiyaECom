import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Spinner } from "./Spinner"

const meta = preview.meta({
  title: "UI/Spinner",
  component: Spinner,
  decorators: [
    (Story) => (
      <span className="text-brand-deep">
        <Story />
      </span>
    ),
  ],
})

/** Without a label the spinner is decoration: whatever holds it says what is happening. */
export const Medium = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("progressbar")).toBeNull()
  },
})
export const Small = meta.story({ args: { size: "sm" } })
/** Standing alone it needs a label: it is then a named progress bar of unknown length. */
export const LargeWithLabel = meta.story({
  name: "Large with label",
  args: { size: "lg", label: "Loading the sample list" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("progressbar", { name: "Loading the sample list" })).toBeVisible()
  },
})
