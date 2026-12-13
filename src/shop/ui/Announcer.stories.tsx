import { useState } from "react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Announcer, AnnouncerProvider, useAnnounce } from "./Announcer"
import { Button } from "./Button"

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

// The region is visually hidden: the story is a button that speaks into it.
const meta = preview.meta({
  title: "UI/Announcer",
  component: Announcer,
  render: () => (
    <AnnouncerProvider>
      <AddAndSay />
      <Announcer />
    </AnnouncerProvider>
  ),
})

/** One polite live region, empty until something is said; it speaks again when the same words repeat. */
export const SpeaksOnPress = meta.story({
  play: async ({ canvas, userEvent }) => {
    const region = canvas.getByRole("status")
    await expect(region).toBeEmptyDOMElement()
    await userEvent.click(canvas.getByRole("button", { name: "Add Rice sample" }))
    await expect(await canvas.findByText("Added Rice sample to your bag", { selector: "[role=status]" })).toBeInTheDocument()
    await userEvent.click(canvas.getByRole("button", { name: "Add Rice sample" }))
    await expect(canvas.getByText(/Pressed 2 times/)).toBeInTheDocument()
  },
})
