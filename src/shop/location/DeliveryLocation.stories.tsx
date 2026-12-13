import { expect, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import type { DeliveryArea } from "@/shop/bag/area"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { DeliveryLocation } from "./DeliveryLocation"

// The top bar's control, on the bar's colour. No story presses "Use my location": that would ask the browser for real; the
// answers are in Location/LocationPanel.
function OnBar({ area }: { area: DeliveryArea | null }) {
  return (
    <BagProviders initial={bagOf([])} actions={memoryActions(bagOf([]))} area={area} fees={{ insideMinor: 750, outsideMinor: 1500, freeOverMinor: 0 }}>
      <div className="flex bg-night px-4 text-[0.8125rem] text-night-text">
        <DeliveryLocation />
      </div>
    </BagProviders>
  )
}

const meta = preview.meta({
  title: "Location/DeliveryLocation",
  component: OnBar,
  tags: ["ai-generated"],
  args: { area: null },
})

export const NothingChosen = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("button", { name: "Choose your delivery area" })).toBeVisible()
  },
})

export const AreaSaved = meta.story({ args: { area: "pom" } })

export const OnPhone = meta.story({ args: { area: "png" }, globals: { viewport: { value: "mobile1", isRotated: false } } })

export const PanelOpenThenChosen = meta.story({
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Choose your delivery area" }))
    await waitFor(() => expect(canvas.getByRole("dialog", { name: "Where should we deliver?" })).toBeVisible())
    await userEvent.click(canvas.getByRole("radio", { name: /Port Moresby/ }))
    await expect(canvas.getByRole("button", { name: "Delivering to Port Moresby", hidden: true })).toBeInTheDocument()
  },
})
