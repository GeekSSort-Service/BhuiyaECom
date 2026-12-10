import { useState } from "react"
import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./Button"
import { Checkbox } from "./Checkbox"
import { Field } from "./Field"
import { RadioGroup } from "./RadioGroup"
import { Select } from "./Select"
import { Sheet } from "./Sheet"

const lines = ["Rice", "Banana", "Milk", "Bread", "Tea", "Eggs", "Oil", "Flour", "Sugar", "Salt", "Tinned fish", "Noodles", "Soap", "Coffee"]

function BagLines() {
  return (
    <ul role="list" className="grid divide-y divide-line">
      {lines.map((name, i) => (
        <li key={name} className="flex items-center justify-between gap-3 py-3">
          <span>
            <span className="block font-semibold">{name} sample</span>
            <span className="text-sm text-muted">Qty {(i % 3) + 1}</span>
          </span>
          <span className="font-extrabold tabular-nums">K {((i + 2) * 3.5).toFixed(2)}</span>
        </li>
      ))}
    </ul>
  )
}

function Filters() {
  return (
    <div className="grid gap-6">
      <RadioGroup
        legend="Sort by"
        name="sheet-sort"
        defaultValue="popular"
        options={[
          { value: "popular", label: "Most popular" },
          { value: "low", label: "Price: low to high" },
          { value: "high", label: "Price: high to low" },
          { value: "new", label: "Newest" },
        ]}
      />
      <fieldset className="grid">
        <legend className="mb-1 text-[0.9375rem] font-semibold">Show only</legend>
        {["On sale", "In stock", "Local", "Organic", "Gluten free", "Family size"].map((label) => (
          <Checkbox key={label} name="sheet-only" value={label} label={label} />
        ))}
      </fieldset>
    </div>
  )
}

function Area() {
  return (
    <div className="grid gap-4 text-[0.9375rem] leading-relaxed">
      <p>Sample: we show the products, prices and delivery times for the area you choose. You can change it at any time.</p>
      <Field label="Delivery area" required>
        {(f) => (
          <Select {...f} name="sheet-area" defaultValue="">
            <option value="">Choose an area</option>
            <option value="a">Sample area A</option>
            <option value="b">Sample area B</option>
          </Select>
        )}
      </Field>
      {Array.from({ length: 5 }, (_, i) => (
        <p key={i} className="text-muted">Sample paragraph {i + 1} so the content is taller than the sheet and scrolls inside it, while the page behind stays still.</p>
      ))}
    </div>
  )
}

const sides = {
  end: { title: "Your bag (sample)", content: <BagLines />, footer: (close: () => void) => <Button full onClick={close}>Go to checkout</Button> },
  bottom: {
    title: "Filters",
    content: <Filters />,
    footer: (close: () => void) => (
      <div className="flex gap-3">
        <Button variant="secondary" className="flex-1" onClick={close}>Clear</Button>
        <Button className="flex-1" onClick={close}>Show results</Button>
      </div>
    ),
  },
  center: {
    title: "Choose your delivery area",
    content: <Area />,
    footer: (close: () => void) => (
      <div className="flex justify-end gap-3">
        <Button variant="secondary" onClick={close}>Cancel</Button>
        <Button onClick={close}>Save area</Button>
      </div>
    ),
  },
  tall: {
    title: "Checkout (sample)",
    content: <Area />,
    footer: (close: () => void) => <Button full onClick={close}>Place order · K52.00</Button>,
  },
} as const

// The sheet is controlled: this wrapper holds `open`. A story starts with it open (the `open` arg) so the sheet is on screen.
const meta = preview.meta({
  title: "UI/Sheet",
  component: Sheet,
  parameters: { layout: "fullscreen" },
  args: { open: true, side: "end", title: sides.end.title, children: null, onClose: fn() },
  render: function Render({ open: start, side = "end", onClose, title: _title, children: _children, footer: _footer, ...rest }) {
    const [open, setOpen] = useState(start)
    const close = () => setOpen(false)
    const look = sides[side as keyof typeof sides]
    return (
      <>
        <div className="p-4">
          <Button onClick={() => setOpen(true)}>{look.title}</Button>
        </div>
        <Sheet {...rest} side={side} open={open} onClose={() => { setOpen(false); onClose() }} title={look.title} footer={look.footer(close)}>
          {look.content}
        </Sheet>
      </>
    )
  },
})

/** From the end edge (the bag): a modal dialog named by its title, with the footer under the scrolling content. */
export const End = meta.story({
  play: async ({ canvas }) => {
    const dialog = canvas.getByRole("dialog", { name: "Your bag (sample)" })
    await waitFor(() => expect(dialog).toBeVisible())
    await expect(dialog).toHaveAttribute("data-side", "end")
    await expect(canvas.getByRole("button", { name: "Go to checkout" })).toBeVisible()
  },
})
/** From the bottom edge (filters). */
export const Bottom = meta.story({
  args: { side: "bottom" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("dialog", { name: "Filters" })).toHaveAttribute("data-side", "bottom")
  },
})
/** In the middle (a choice). */
export const Center = meta.story({
  args: { side: "center" },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("dialog", { name: "Choose your delivery area" })).toHaveAttribute("data-side", "center")
  },
})
/** Opened by a button: the close button closes it, tells the caller, and the focus goes back to the button that opened it. */
export const OpenAndClose = meta.story({
  args: { open: false },
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.queryByRole("dialog")).toBeNull()
    const opener = canvas.getByRole("button", { name: "Your bag (sample)" })
    await userEvent.click(opener)
    const dialog = await canvas.findByRole("dialog", { name: "Your bag (sample)" })
    await waitFor(() => expect(dialog).toBeVisible())
    await userEvent.click(canvas.getByRole("button", { name: "Close" }))
    await waitFor(() => expect(canvas.queryByRole("dialog")).toBeNull())
    await expect(args.onClose).toHaveBeenCalledTimes(1)
    await expect(opener).toHaveFocus()
  },
})
/** A whole task (the checkout): the full screen on a phone, a tall centred box on a wide screen. Only Esc, the back gesture
 * or the close button close it: a click on the backdrop does nothing, so nothing typed is lost. */
export const Tall = meta.story({
  tags: ["ai-generated"],
  args: { side: "tall", dismiss: "request" },
  play: async ({ canvas, userEvent }) => {
    const dialog = canvas.getByRole("dialog", { name: "Checkout (sample)" })
    await waitFor(() => expect(dialog).toBeVisible())
    await expect(dialog).toHaveAttribute("closedby", "closerequest")
    // a press in the top-left corner is on the backdrop (the box is centred): it stays open
    await userEvent.pointer({ keys: "[MouseLeft]", coords: { clientX: 2, clientY: 2 } })
    await expect(dialog).toBeVisible()
  },
})

export const TallOnPhone = meta.story({ tags: ["ai-generated"], args: { side: "tall", dismiss: "request" }, globals: { viewport: { value: "mobile2", isRotated: false } } })
