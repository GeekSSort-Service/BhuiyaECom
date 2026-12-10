import { useState } from "react"
import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import type { DeliveryArea } from "./area"
import { DeliveryAreaPicker } from "./DeliveryAreaPicker"

const meta = preview.meta({
  title: "Bag/DeliveryAreaPicker",
  component: DeliveryAreaPicker,
  tags: ["ai-generated"],
  args: { value: null, onChange: fn(), prices: { pom: 750, png: 1500 }, currencyCode: "pgk" },
  // the story holds the choice, as the bag panel does
  render: (args) => {
    const [value, setValue] = useState<DeliveryArea | null>(args.value)
    return (
      <div className="w-full max-w-sm">
        <DeliveryAreaPicker {...args} value={value} onChange={(area) => (setValue(area), args.onChange(area))} />
      </div>
    )
  },
})

/** Nothing chosen yet. */
export const NoneChosen = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("radio", { name: /Rest of PNG/ }))
    await expect(args.onChange).toHaveBeenCalledWith("png")
  },
})

export const PortMoresbyChosen = meta.story({ args: { value: "pom" } })

/** Free in both areas (the bag reached the threshold). */
export const BothFree = meta.story({ args: { value: "png", prices: { pom: 0, png: 0 } } })

/** The shop's charges could not be read: the areas without prices. */
export const PricesUnknown = meta.story({ args: { prices: { pom: null, png: null } } })
