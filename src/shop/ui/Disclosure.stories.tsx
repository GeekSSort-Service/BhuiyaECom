import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Disclosure } from "./Disclosure"

const meta = preview.meta({
  title: "UI/Disclosure",
  component: Disclosure,
  args: { summary: "How do I pay?", children: "Sample answer: cash on delivery. Pay the rider when your order arrives." },
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
})

/** Native details/summary: no script. A click on the summary opens it. */
export const Closed = meta.story({
  play: async ({ canvas, userEvent }) => {
    const summary = canvas.getByText("How do I pay?")
    const details = summary.closest("details")!
    await expect(details).not.toHaveAttribute("open")
    await userEvent.click(summary)
    await expect(details).toHaveAttribute("open")
    await expect(canvas.getByText(/cash on delivery/)).toBeVisible()
  },
})
export const Open = meta.story({
  args: {
    summary: "Can I change my order after placing it?",
    children: "Sample answer: yes, until it is packed. Call the shop with your order number and we will change it for you.",
    defaultOpen: true,
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/until it is packed/)).toBeVisible()
  },
})
/** The chevron stays at the top when the question wraps. */
export const LongSummary = meta.story({
  args: { summary: "A longer question that wraps onto a second line on a phone, to see the chevron stay at the top", children: "Sample answer." },
  decorators: [
    (Story) => (
      <div className="max-w-xs">
        <Story />
      </div>
    ),
  ],
})
