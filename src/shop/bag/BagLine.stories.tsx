import { useState, type ReactNode } from "react"
import { expect, userEvent, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { bagLine, bagOf, memoryActions } from "@/shop/testing/bag-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import { BagLine } from "./BagLine"
import { useBag } from "./BagProvider"
import { BagProviders } from "./BagProviders"
import type { Bag } from "./types"

const rice = bagLine(1, { title: "Basmati rice sample", variantTitle: "5 kg", imageUrl: sampleImage("Rice", "#E8D2A6", 160), unitMinor: 2450, wasUnitMinor: 2900, quantity: 2, lineMinor: 4900, maxQuantity: 40 })

/** The shop's bag providers around a bag held in memory (no API); the actions are made once so the bag keeps its changes. */
function Shop({ bag, fail, children }: { bag: Bag; fail?: NonNullable<Parameters<typeof memoryActions>[1]>["fail"]; children: ReactNode }) {
  const [actions] = useState(() => memoryActions(bag, { fail }))
  return (
    <BagProviders initial={bag} actions={actions}>
      {children}
    </BagProviders>
  )
}

/** The bag's lines, so a change in the bag shows on the line (as in the drawer). */
function BagLines({ currencyCode }: { currencyCode: string }) {
  const { bag } = useBag()
  return bag.lines.map((line) => <BagLine key={line.lineId} line={line} currencyCode={currencyCode} />)
}

// The line wired to the bag, as the drawer and the bag page use it.
const meta = preview.meta({
  title: "Bag/BagLine",
  component: BagLine,
  args: { line: rice, currencyCode: "pgk" },
  render: (args) => <BagLines currencyCode={args.currencyCode} />,
  // a story may say `parameters: { shop: { fail } }` to make every change fail
  decorators: [
    (Story, { parameters }) => (
      <Shop bag={bagOf([rice])} fail={parameters.shop?.fail}>
        <ul role="list" className="grid max-w-[26rem] divide-y divide-line rounded-lg border border-line bg-card px-4">
          <Story />
        </ul>
      </Shop>
    ),
  ],
})

export const Default = meta.story()

/** Taps show at once; the bag hears the last number after a pause, then the line stops being busy. */
export const ChangeQuantity = meta.story({
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getByRole("button", { name: "One more Basmati rice sample" }))
    await expect(canvas.getByRole("textbox", { name: "Quantity of Basmati rice sample" })).toHaveValue("3")
    await waitFor(() => expect(canvas.getByRole("group", { name: "Quantity of Basmati rice sample" })).not.toHaveAttribute("aria-busy"), { timeout: 3000 })
    await expect(canvas.getByRole("textbox", { name: "Quantity of Basmati rice sample" })).toHaveValue("3")
  },
})

/** The shop is down: the line keeps its number and says why beside it. */
export const Refused = meta.story({
  parameters: { shop: { fail: { ok: false, error: "unavailable", message: "" } } },
  play: async ({ canvas }) => {
    await userEvent.click(canvas.getAllByRole("button", { name: "Remove Basmati rice sample from your bag" })[0])
    await expect(await canvas.findByRole("listitem")).toHaveTextContent("The shop is having trouble right now")
  },
})
