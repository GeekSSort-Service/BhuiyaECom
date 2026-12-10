import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { HelpContact } from "./HelpContact"

// sample values only: the owner has not given the shop's real contact details yet
const meta = preview.meta({
  title: "Info/HelpContact",
  component: HelpContact,
  tags: ["ai-generated"],
  decorators: [
    (Story) => (
      <div className="max-w-2xl">
        <Story />
      </div>
    ),
  ],
})

export const AllDetails = meta.story({
  args: {
    phone: { label: "7000 0000", href: "tel:+67570000000" },
    email: "help@shop.example",
    hours: "Sample: Monday to Saturday, morning to evening",
    address: "Sample: a street in Port Moresby",
    mapUrl: "https://maps.example/shop",
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("link", { name: "7000 0000" })).toHaveAttribute("href", "tel:+67570000000")
    await expect(canvas.getByRole("link", { name: "help@shop.example" })).toHaveAttribute("href", "mailto:help@shop.example")
    await expect(canvas.getByRole("link", { name: "Open the map" })).toHaveAttribute("href", "https://maps.example/shop")
  },
})

/** Only what is given shows. */
export const PhoneOnly = meta.story({ args: { phone: { label: "7000 0000", href: "tel:+67570000000" } } })

/** Nothing given, nothing drawn. */
export const Empty = meta.story({
  args: {},
  play: async ({ canvasElement }) => {
    await expect(canvasElement.querySelector(".help-contact")).toBeNull()
  },
})
