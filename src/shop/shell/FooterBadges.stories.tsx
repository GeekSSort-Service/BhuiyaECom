import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AppBadges, PaymentBadges } from "./FooterBadges"

const meta = preview.meta({
  component: PaymentBadges,
  tags: ["ai-generated"],
  // made for the charcoal footer
  decorators: [
    (Story) => (
      <div className="bg-night p-6">
        <Story />
      </div>
    ),
  ],
})

export const CashOnDelivery = meta.story({
  args: { methods: ["Cash on delivery"] },
  play: async ({ canvas }) => {
    const list = canvas.getByRole("list", { name: "Ways to pay" })
    await expect(list).toHaveTextContent("Cash on delivery")
  },
})

export const SeveralMethods = meta.story({ args: { methods: ["Cash on delivery", "Cash at the till", "Mobile money"] } })

/** Nothing to show, nothing drawn. */
export const NoMethods = meta.story({
  args: { methods: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("list")).toBeNull()
  },
})

export const Apps = meta.story({
  render: () => <AppBadges apps={[{ store: "Google Play", href: "https://example.test/play" }, { store: "App Store", href: "https://example.test/apps" }]} />,
  play: async ({ canvas }) => {
    // each badge names the store and links to where the shop put it
    await expect(canvas.getByRole("link", { name: /Google Play/ })).toHaveAttribute("href", "https://example.test/play")
    await expect(canvas.getAllByRole("link")).toHaveLength(2)
  },
})
