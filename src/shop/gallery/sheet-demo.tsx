"use client"
// The three sheets for the gallery, each opened by a button and full of sample content long enough to scroll inside.
// Sample data only; dev only.
import { useState } from "react"
import { Button } from "@/shop/ui/Button"
import { Checkbox } from "@/shop/ui/Checkbox"
import { Field } from "@/shop/ui/Field"
import { RadioGroup } from "@/shop/ui/RadioGroup"
import { Select } from "@/shop/ui/Select"
import { Sheet } from "@/shop/ui/Sheet"

type Side = "end" | "bottom" | "center"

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
        name="g-sheet-sort"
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
          <Checkbox key={label} name="g-sheet-only" value={label} label={label} />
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
          <Select {...f} name="g-sheet-area" defaultValue="">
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

export function SheetDemo() {
  const [open, setOpen] = useState<Side | null>(null)
  const close = () => setOpen(null)
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Button icon="bag" onClick={() => setOpen("end")}>Open the bag (end)</Button>
        <Button variant="secondary" onClick={() => setOpen("bottom")}>Open filters (bottom)</Button>
        <Button variant="secondary" onClick={() => setOpen("center")}>Choose an area (center)</Button>
      </div>
      <Sheet open={open === "end"} onClose={close} side="end" title="Your bag (sample)" footer={<Button full onClick={close}>Go to checkout</Button>}>
        <BagLines />
      </Sheet>
      <Sheet
        open={open === "bottom"}
        onClose={close}
        side="bottom"
        title="Filters"
        footer={
          <div className="flex gap-3">
            <Button variant="secondary" className="flex-1" onClick={close}>Clear</Button>
            <Button className="flex-1" onClick={close}>Show results</Button>
          </div>
        }
      >
        <Filters />
      </Sheet>
      <Sheet
        open={open === "center"}
        onClose={close}
        side="center"
        title="Choose your delivery area"
        footer={
          <div className="flex justify-end gap-3">
            <Button variant="secondary" onClick={close}>Cancel</Button>
            <Button onClick={close}>Save area</Button>
          </div>
        }
      >
        <Area />
      </Sheet>
    </>
  )
}
