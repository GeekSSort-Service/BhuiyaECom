import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { TextInput } from "@/shop/ui/TextInput"
import { ErrorSummary } from "./ErrorSummary"
import type { CheckoutField } from "./types"

const idFor = (field: CheckoutField) => `field-${field}`

const meta = preview.meta({
  component: ErrorSummary,
  tags: ["ai-generated"],
  args: { idFor },
  // the fields the links point at, below the summary
  decorators: [
    (Story) => (
      <div className="grid max-w-xl gap-4">
        <Story />
        <TextInput id={idFor("fullName")} aria-label="Full name" />
        <TextInput id={idFor("phone")} aria-label="Mobile number" />
      </div>
    ),
  ],
})

export const OneDetail = meta.story({
  args: { items: [["phone", "Enter a mobile number, for example 7000 0000"]] },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Check 1 detail before you place your order")).toBeVisible()
  },
})

export const ManyDetails = meta.story({
  args: {
    items: [
      ["fullName", "Enter your full name"],
      ["phone", "Enter a mobile number, for example 7000 0000"],
    ],
  },
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByText("Check 2 details before you place your order")).toBeVisible()
    // a link moves the focus into its field, not only the scroll
    await userEvent.click(canvas.getByRole("link", { name: "Enter a mobile number, for example 7000 0000" }))
    await expect(canvas.getByLabelText("Mobile number")).toHaveFocus()
  },
})
