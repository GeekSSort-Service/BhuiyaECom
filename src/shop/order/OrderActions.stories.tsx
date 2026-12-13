import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { CopyButton, PrintButton } from "./OrderActions"

const meta = preview.meta({
  component: CopyButton,
  tags: ["ai-generated"],
  args: { text: "BH-1042" },
})

export const Copy = meta.story({
  play: async ({ canvas, userEvent }) => {
    // the status beside the button is the live region: empty before, a message after
    await expect(canvas.getByRole("status")).toBeEmptyDOMElement()
    await userEvent.click(canvas.getByRole("button", { name: /Copy/ }))
    await expect(await canvas.findByText(/Copied|Could not copy/)).toBeVisible()
  },
})

/** The button says what it copies to a screen reader ("Copy order number"). */
export const CopiesATrackingLink = meta.story({
  args: { text: "https://example.test/track/BH-1042", what: "tracking link" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Copy tracking link" })).toBeVisible()
  },
})

export const Print = meta.story({ render: () => <PrintButton /> })
