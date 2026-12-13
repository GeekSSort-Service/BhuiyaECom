import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { TextInput } from "@/shop/ui/TextInput"
import { CheckoutSection } from "./CheckoutSection"

const meta = preview.meta({
  component: CheckoutSection,
  tags: ["ai-generated"],
  args: { step: 1, title: "Contact" },
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
})

export const WithHint = meta.story({
  args: {
    hint: "We call or text you about your delivery.",
    children: <TextInput aria-label="Full name" autoComplete="name" />,
  },
  play: async ({ canvas }) => {
    // the section is named by its heading, and the hint sits under it
    await expect(canvas.getByRole("region", { name: "Contact" })).toBeVisible()
    await expect(canvas.getByText("We call or text you about your delivery.")).toBeVisible()
  },
})

export const SecondStep = meta.story({
  args: { step: 2, title: "Delivery address", children: <TextInput aria-label="Suburb" /> },
})

/** The one CSS check of the project: the number disc is the brand gold (`bg-brand`, #F4B63B), so it fails if the shop's CSS did not load. */
export const CssCheck = meta.story({
  args: { children: <TextInput aria-label="Full name" /> },
  play: async ({ canvas }) => {
    const disc = canvas.getByText("1")
    await expect(getComputedStyle(disc).backgroundColor).toBe("rgb(244, 182, 59)")
  },
})
