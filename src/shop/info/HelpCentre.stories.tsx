import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { helpGroups } from "./help"
import { HelpCentre } from "./HelpCentre"

const meta = preview.meta({
  title: "Info/HelpCentre",
  component: HelpCentre,
  tags: ["ai-generated"],
  args: { groups: helpGroups() },
  decorators: [
    (Story) => (
      <div className="info-page">
        <Story />
      </div>
    ),
  ],
})

/** What the live page shows today: the four topics, every answer closed, no contact box. */
export const Default = meta.story({
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Payment" })).toBeVisible()
    await expect(canvas.queryByRole("heading", { name: "Contact us" })).not.toBeInTheDocument()
    const summary = canvas.getByText("How do I pay?")
    await userEvent.click(summary)
    await expect(summary.closest("details")).toHaveAttribute("open")
    await expect(canvas.getByText(/Cash on delivery\. Pay the rider/)).toBeVisible()
  },
})

/** An answer with a link to another page. */
export const AnswerWithLink = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByText("How do I track my order?"))
    await expect(canvas.getByRole("link", { name: "Track an order" })).toHaveAttribute("href", "/track")
  },
})

/** Once the owner writes a returns policy it becomes a fifth topic (sample text). */
export const WithReturns = meta.story({
  args: { groups: helpGroups({ returns: "Sample policy: the owner's own words go here." }) },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Returns" })).toBeVisible()
  },
})

/** Once the owner gives contact details (sample values). */
export const WithContact = meta.story({
  args: { contact: { phone: { label: "7000 0000", href: "tel:+67570000000" }, hours: "Sample: Monday to Saturday" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("heading", { level: 2, name: "Contact us" })).toBeVisible()
  },
})
