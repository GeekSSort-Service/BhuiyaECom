import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { BagProviders } from "@/shop/bag/BagProviders"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { checkoutSummary } from "@/shop/testing/checkout"
import { CheckoutClient } from "./CheckoutClient"
import type { PlaceResult } from "./types"

const start = bagOf([bagLine(1)])
const options = [{ id: "so_inside_dhaka", label: "Port Moresby", priceMinor: 1000 }, { id: "so_outside_dhaka", label: "Rest of PNG", priceMinor: 2500 }]

// The checkout as the shop has it: Papua New Guinea's provinces, a delivery zone that follows the province, and the move to the order
// page when placed (the router is the Storybook framework's own). The Server Action is a fake here.
const meta = preview.meta({
  title: "Checkout/CheckoutClient",
  component: CheckoutClient,
  tags: ["ai-generated"],
  // appDirectory: the Storybook framework mounts the App Router, so useRouter works (the push to the order page does nothing here)
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true } },
  args: { summary: checkoutSummary("pgk", { deliveryMinor: null, totalMinor: 3400 }), options, place: fn(async (): Promise<PlaceResult> => ({ ok: true, orderId: "order_sample" })) },
  decorators: [
    (Story) => (
      <BagProviders initial={start} actions={memoryActions(start)}>
        <div className="mx-auto max-w-6xl p-4">
          <Story />
        </div>
      </BagProviders>
    ),
  ],
})

/** Pick a province and the delivery zone that goes with it is chosen for the shopper; the total on the button follows. */
export const ZoneFollowsProvince = meta.story({
  play: async ({ canvas, userEvent }) => {
    const province = canvas.getByRole("combobox", { name: "Province" })
    await userEvent.selectOptions(province, "National Capital District")
    await expect(canvas.getByRole("radio", { name: /Port Moresby/ })).toBeChecked()
    await userEvent.selectOptions(province, "Morobe")
    await expect(canvas.getByRole("radio", { name: /Rest of PNG/ })).toBeChecked()
  },
})

/** The shop refuses the order (stock ran out): its words in an alert, and everything typed stays. */
export const Refused = meta.story({
  args: { place: fn(async (): Promise<PlaceResult> => ({ ok: false, message: "Some variant does not have the required inventory" })) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Full name" }), "Mere Kila")
    await userEvent.type(canvas.getByRole("textbox", { name: "Mobile number" }), "7000 0000")
    await userEvent.type(canvas.getByRole("textbox", { name: "House, lot or street, or village" }), "Lot 5")
    await userEvent.type(canvas.getByRole("textbox", { name: "Town or district" }), "Lae")
    await userEvent.selectOptions(canvas.getByRole("combobox", { name: "Province" }), "Morobe")
    await userEvent.click(canvas.getByRole("button", { name: /Place order/ }))
    await expect(await canvas.findByText("Some variant does not have the required inventory")).toBeVisible()
  },
})

/** The bag panel's area was Port Moresby: the province and its zone are picked already, the fee is in the total. */
export const FromPortMoresby = meta.story({
  args: { area: "pom" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("combobox", { name: "Province" })).toHaveValue("National Capital District")
    await expect(canvas.getByRole("radio", { name: /Port Moresby/ })).toBeChecked()
  },
})

/** The server's total moved since the shopper looked: it says so and nothing is placed. */
export const TotalChanged = meta.story({
  args: { area: "pom", place: fn(async (): Promise<PlaceResult> => ({ ok: false, refresh: true, message: "The total is now K48.00: a price or the delivery changed. Please look over your order, then place it again." })) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Full name" }), "Mere Kila")
    await userEvent.type(canvas.getByRole("textbox", { name: "Mobile number" }), "7000 0000")
    await userEvent.type(canvas.getByRole("textbox", { name: "House, lot or street, or village" }), "Lot 5")
    await userEvent.type(canvas.getByRole("textbox", { name: "Town or district" }), "Port Moresby")
    await userEvent.click(canvas.getByRole("button", { name: /Place order/ }))
    await expect(await canvas.findByText(/The total is now K48\.00/)).toBeVisible()
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
