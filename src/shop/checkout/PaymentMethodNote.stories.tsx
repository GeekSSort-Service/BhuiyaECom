import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { cashOnDelivery } from "./payment"
import { PaymentMethodNote } from "./PaymentMethodNote"

const meta = preview.meta({
  title: "Checkout/PaymentMethodNote",
  component: PaymentMethodNote,
  args: { methods: [cashOnDelivery()] },
  decorators: [(Story) => <div className="w-full max-w-md"><Story /></div>],
})

/** Cash on delivery only (the launch): a plain statement, no choice. */
export const CashOnDeliveryOnly = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("radio")).not.toBeInTheDocument()
  },
})

/** More than one way to pay becomes a radio group (sample second method). */
export const SeveralMethods = meta.story({
  args: { methods: [cashOnDelivery(), { id: "mobile", label: "Mobile money (sample)", text: "Sample: pay from your phone wallet." }] },
  play: async ({ canvas }) => {
    await expect(canvas.getAllByRole("radio")).toHaveLength(2)
  },
})
