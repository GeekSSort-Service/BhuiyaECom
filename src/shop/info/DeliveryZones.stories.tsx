import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { DeliveryZones } from "./DeliveryZones"

const capital = "Port Moresby (National Capital District)"
const rest = "Rest of Papua New Guinea"

const meta = preview.meta({
  title: "Info/DeliveryZones",
  component: DeliveryZones,
  tags: ["ai-generated"],
  args: { zones: [{ name: capital }, { name: rest }] },
  decorators: [
    (Story) => (
      <div className="info-page">
        <Story />
      </div>
    ),
  ],
})

/** What the live page shows today: names only, no fee. */
export const NamesOnly = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Delivery zones" })).toBeVisible()
    await expect(canvas.queryByText("Delivery fee")).not.toBeInTheDocument()
  },
})

/** Once fees are wired in (sample amounts, not the shop's). */
export const WithFees = meta.story({
  args: {
    zones: [
      { name: capital, fee: { minor: 0, currencyCode: "pgk" } },
      { name: rest, fee: { minor: 2500, currencyCode: "pgk" } },
    ],
  },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Free")).toBeVisible()
    await expect(canvas.getByText("K25.00")).toBeVisible()
  },
})

/** A zone with the owner's note (sample text). */
export const WithNotes = meta.story({
  args: { zones: [{ name: capital, note: "Sample note: the owner's own words." }, { name: rest, note: "Sample note." }] },
})

/** Narrow screen: the cards stack. */
export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
