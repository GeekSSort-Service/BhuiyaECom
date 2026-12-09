"use client"
// Small live wrappers for the gallery: the components that need state to be tried by hand. Sample data only; dev only.
import { useState } from "react"
import { Announcer, AnnouncerProvider, useAnnounce } from "@/shop/ui/Announcer"
import { Button } from "@/shop/ui/Button"
import { Chip } from "@/shop/ui/Chip"
import { QuantityStepper } from "@/shop/ui/QuantityStepper"

type StepperProps = { start: number; min?: number; max: number; label: string; pending?: boolean; disabled?: boolean }

/** A stepper that keeps its own number, so it can be pressed and typed into. */
export function StepperDemo({ start, ...rest }: StepperProps) {
  const [value, setValue] = useState(start)
  return <QuantityStepper {...rest} value={value} onChange={setValue} />
}

/** Filter chips that switch on and off. */
export function ChipDemo({ labels, on }: { labels: string[]; on: string[] }) {
  const [chosen, setChosen] = useState(new Set(on))
  const toggle = (label: string) =>
    setChosen((now) => {
      const next = new Set(now)
      if (next.has(label)) next.delete(label)
      else next.add(label)
      return next
    })
  return (
    <div className="flex flex-wrap gap-1">
      {labels.map((label) => (
        <Chip key={label} pressed={chosen.has(label)} onClick={() => toggle(label)}>
          {label}
        </Chip>
      ))}
    </div>
  )
}

function AddAndSay() {
  const announce = useAnnounce()
  const [count, setCount] = useState(0)
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button
        icon="plus"
        onClick={() => {
          setCount((n) => n + 1)
          announce("Added Rice sample to your bag")
        }}
      >
        Add Rice sample
      </Button>
      <span className="text-sm text-muted">Pressed {count} times; a screen reader says &ldquo;Added Rice sample to your bag&rdquo; each time.</span>
    </div>
  )
}

/** The live region with one button that speaks; the region is visually hidden. */
export function AnnounceDemo() {
  return (
    <AnnouncerProvider>
      <AddAndSay />
      <Announcer />
    </AnnouncerProvider>
  )
}
