import { expect, fn, userEvent } from "storybook/test"
import preview from "../../../.storybook/preview"
import { bagLine } from "@/shop/testing/bag-fixtures"
import { sampleImage } from "@/shop/testing/fixtures"
import { BagLineView } from "./BagLineView"

const pic = (label: string, color: string) => sampleImage(label, color, 160)

// From props only; BagLine (own stories) wires it to the bag. A line is a list item, so each story sits in a list.
const meta = preview.meta({
  title: "Bag/BagLineView",
  component: BagLineView,
  args: {
    currencyCode: "pgk",
    line: bagLine(1, { title: "Basmati rice sample", variantTitle: "5 kg", imageUrl: pic("Rice", "#E8D2A6"), unitMinor: 2450, wasUnitMinor: 2900, quantity: 2, lineMinor: 4900, maxQuantity: 40 }),
    quantity: 2,
    onQuantity: fn(),
    onRemove: fn(),
  },
  decorators: [
    (Story) => (
      <ul role="list" className="grid max-w-[26rem] divide-y divide-line rounded-lg border border-line bg-card px-4">
        <Story />
      </ul>
    ),
  ],
})

/** On sale, with a picture: the regular price struck out. */
export const OnSale = meta.story({
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "One more Basmati rice sample" }))
    await expect(args.onQuantity).toHaveBeenCalledWith(3)
    await userEvent.click(canvas.getByRole("button", { name: "One less Basmati rice sample" }))
    await expect(args.onQuantity).toHaveBeenCalledWith(1)
  },
})

/** Close to the limit: "Only N left" before the shopper reaches it. */
export const FewLeft = meta.story({
  args: {
    line: bagLine(2, { title: "Sweet bananas sample", variantTitle: "1 bunch", imageUrl: pic("Banana", "#FFD23F"), unitMinor: 650, quantity: 3, lineMinor: 1950, maxQuantity: 4 }),
    quantity: 3,
  },
})

export const NoPictureLongName = meta.story({
  args: {
    line: bagLine(3, { title: "Fresh milk sample with a long name that wraps onto two lines", variantTitle: "1 litre", unitMinor: 480, quantity: 1, lineMinor: 480 }),
    quantity: 1,
  },
  play: async ({ canvas, args }) => {
    // at 1 the minus is the remove action
    await userEvent.click(canvas.getAllByRole("button", { name: /^Remove Fresh milk sample/ })[0])
    await expect(args.onRemove).toHaveBeenCalled()
  },
})

/** A change is on its way: aria-busy, the picture fades. */
export const Saving = meta.story({
  args: { line: bagLine(4, { title: "Tea sample", imageUrl: pic("Tea", "#2E7D4F"), quantity: 2, lineMinor: 2000 }), quantity: 3, pending: true },
})

/** The shop refused the change: the words stay beside the line. */
export const Refused = meta.story({
  args: {
    line: bagLine(5, { title: "Eggs sample", variantTitle: "12 pack", quantity: 6, lineMinor: 6000 }),
    quantity: 6,
    error: "Sorry, an item in your bag is out of stock.",
  },
})

/** None left: the number cannot change, the remove button takes it out. */
export const SoldOut = meta.story({
  args: { line: bagLine(6, { title: "Bread sample", maxQuantity: 0 }), quantity: 1 },
  play: async ({ canvas, args }) => {
    // the stepper's own minus is disabled; the first match is the remove button beside the name
    await userEvent.click(canvas.getAllByRole("button", { name: "Remove Bread sample from your bag" })[0])
    await expect(args.onRemove).toHaveBeenCalledOnce()
  },
})

/** A part of a bundle: it says which bundle, has no stepper (a bundle is bought whole), and its remove button takes the whole bundle out. */
export const PartOfABundle = meta.story({
  args: { line: bagLine(1, { title: "Basmati rice sample", variantTitle: "5 kg", imageUrl: pic("Rice", "#E8D2A6"), unitMinor: 2789, quantity: 1, lineMinor: 2789, bundle: { id: "bnd_1", title: "Weekend rice and oil pack" } }), quantity: 1 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText("Part of Weekend rice and oil pack")).toBeVisible()
    await expect(canvas.queryByRole("group", { name: /Quantity of/ })).not.toBeInTheDocument()
    await expect(canvas.getByRole("button", { name: /the whole bundle/ })).toBeVisible()
  },
})
