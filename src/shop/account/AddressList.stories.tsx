import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AddressList } from "./AddressList"
import { sampleAddresses } from "./fixtures"
import type { ActionResult } from "./types"

const answer = (result: ActionResult) => fn(async (): Promise<ActionResult> => result)

const meta = preview.meta({
  title: "Account/AddressList",
  component: AddressList,
  tags: ["ai-generated"],
  args: { addresses: sampleAddresses, onRemove: answer({ kind: "ok" }), onMakeDefault: answer({ kind: "ok" }) },
  decorators: [(Story) => <div className="w-full max-w-3xl"><Story /></div>],
})

/** The default is marked in words; each button names its address for a screen reader. */
export const Default = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByText("Default")).toBeVisible()
    await userEvent.click(canvas.getByRole("button", { name: "Make default Mere Kila, Waigani" }))
    await expect(args.onMakeDefault).toHaveBeenCalledWith("addr_work")
    await expect(await canvas.findByText("Default address changed.")).toBeVisible()
  },
})

/** After a removal the list takes the focus and a line says what happened. */
export const Removed = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Remove Mere Kila, Boroko" }))
    await expect(args.onRemove).toHaveBeenCalledWith("addr_home")
    await expect(await canvas.findByText("Address removed.")).toBeVisible()
    await expect(canvas.getByRole("list", { name: "Your addresses" })).toHaveFocus()
  },
})

export const Pending = meta.story({
  args: { onRemove: fn(() => new Promise<ActionResult>(() => {})) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Remove Mere Kila, Boroko" }))
    await expect(canvas.getByRole("button", { name: "Remove Mere Kila, Boroko" })).toHaveAttribute("aria-busy", "true")
  },
})

export const Failed = meta.story({
  args: { onMakeDefault: answer({ kind: "error" }) },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Make default Mere Kila, Waigani" }))
    await expect(await canvas.findByRole("alert")).toHaveTextContent("We could not change your addresses.")
  },
})

export const Empty = meta.story({ args: { addresses: [] } })

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
