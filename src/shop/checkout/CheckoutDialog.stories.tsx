import { useEffect, useState } from "react"
import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { BagProviders } from "@/shop/bag/BagProviders"
import { useBagUi } from "@/shop/bag/BagUi"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { checkoutSummary } from "@/shop/testing/checkout"
import { Button } from "@/shop/ui/Button"
import { CheckoutDialog, type CheckoutLoad } from "./CheckoutDialog"
import type { PlaceResult } from "./types"

const start = bagOf([bagLine(1)])
const options = [{ id: "so_inside_dhaka", label: "Port Moresby", priceMinor: 1000 }, { id: "so_outside_dhaka", label: "Rest of PNG", priceMinor: 2500 }]
const ready: CheckoutLoad = { ok: true, summary: checkoutSummary("pgk", { deliveryMinor: null, totalMinor: 3400, savedMinor: 500 }), options }

function Opener({ openAtStart }: { openAtStart: boolean }) {
  const ui = useBagUi()
  const open = ui.openCheckout
  useEffect(() => {
    if (openAtStart) open?.()
  }, [openAtStart, open])
  return <Button onClick={() => open?.()}>Checkout · K44.00</Button>
}

// The popup as the shop mounts it (BagRoot): the bag around it, an opener standing in for the bag panel's "Checkout" button,
// and fake load and place actions (nothing here reads the shop or places an order). appDirectory: the router is the framework's.
const meta = preview.meta({
  title: "Checkout/CheckoutDialog",
  component: CheckoutDialog,
  tags: ["ai-generated"],
  parameters: { layout: "fullscreen", nextjs: { appDirectory: true }, openAtStart: true },
  args: { load: fn(async () => ready), place: fn(async (): Promise<PlaceResult> => ({ ok: true, orderId: "order_sample" })) },
  render: function Render(args, { parameters }) {
    const [actions] = useState(() => memoryActions(start))
    return (
      <BagProviders initial={start} actions={actions} area="pom" checkout>
        <div className="p-4">
          <Opener openAtStart={parameters.openAtStart as boolean} />
        </div>
        <CheckoutDialog {...args} />
      </BagProviders>
    )
  },
})

const dialogOf = (canvas: { getByRole: (role: "dialog", opts: { name: string }) => HTMLElement }) => canvas.getByRole("dialog", { name: "Checkout" })

/** Read and ready: the form in one column, the province from the bag panel's area, the button with the total stuck to the bottom. */
export const Ready = meta.story({
  play: async ({ canvas }) => {
    await waitFor(() => expect(dialogOf(canvas)).toBeVisible())
    await expect(await canvas.findByRole("combobox", { name: "Province" })).toHaveValue("National Capital District")
    await expect(dialogOf(canvas)).toHaveAttribute("closedby", "closerequest")
  },
})

/** While the bag is read (the first time it opens). */
export const Loading = meta.story({
  args: { load: fn(() => new Promise<CheckoutLoad>(() => {})) },
  play: async ({ canvas }) => {
    const words = await canvas.findByText("Getting your checkout ready…")
    await waitFor(() => expect(words).toBeVisible())
  },
})

/** The shop could not be reached: the checkout page and a second try are offered. */
export const Failed = meta.story({
  args: { load: fn(async (): Promise<CheckoutLoad> => ({ ok: false, reason: "failed" })) },
  play: async ({ canvas }) => {
    const words = await canvas.findByText("We could not open the checkout here")
    await waitFor(() => expect(words).toBeVisible())
    await expect(canvas.getByRole("link", { name: "Open the checkout page" })).toHaveAttribute("href", "/checkout")
  },
})

/** The bag was emptied in another tab. */
export const Empty = meta.story({
  args: { load: fn(async (): Promise<CheckoutLoad> => ({ ok: false, reason: "empty" })) },
  play: async ({ canvas }) => {
    const words = await canvas.findByText(/Your bag is empty/)
    await waitFor(() => expect(words).toBeVisible())
  },
})

/** Closed and opened again: what was typed is still there. */
export const KeepsWhatWasTyped = meta.story({
  parameters: { openAtStart: false },
  play: async ({ canvas, userEvent }) => {
    const opener = canvas.getByRole("button", { name: "Checkout · K44.00" })
    await userEvent.click(opener)
    await userEvent.type(await canvas.findByRole("textbox", { name: "Full name" }), "Mere Kila")
    await userEvent.click(canvas.getByRole("button", { name: "Close" }))
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull())
    await expect(opener).toHaveFocus()
    await userEvent.click(opener)
    await expect(await canvas.findByRole("textbox", { name: "Full name" })).toHaveValue("Mere Kila")
  },
})

/** The server's total moved: it says so, nothing is placed, and the prices are read again. */
export const TotalChanged = meta.story({
  args: { place: fn(async (): Promise<PlaceResult> => ({ ok: false, refresh: true, message: "The total is now K48.00: a price or the delivery changed. Please look over your order, then place it again." })) },
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.type(await canvas.findByRole("textbox", { name: "Full name" }), "Mere Kila")
    await userEvent.type(canvas.getByRole("textbox", { name: "Mobile number" }), "7000 0000")
    await userEvent.type(canvas.getByRole("textbox", { name: "House, lot or street, or village" }), "Lot 5")
    await userEvent.type(canvas.getByRole("textbox", { name: "Town or district" }), "Port Moresby")
    await userEvent.click(canvas.getByRole("button", { name: /Place order/ }))
    await expect(await canvas.findByText(/The total is now K48\.00/)).toBeVisible()
    await waitFor(() => expect(args.load).toHaveBeenCalledTimes(2))
  },
})

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
