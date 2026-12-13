import { useState } from "react"
import preview from "../../../.storybook/preview"
import { expect, fn } from "storybook/test"
import { Button } from "@/shop/ui/Button"
import { NoticeCard } from "./CookieNotice"

// The storage note itself, in place (no fixed placement, no storage): what the gallery shows. CookieNotice is the connected one.
const meta = preview.meta({
  title: "Shell/NoticeCard",
  component: NoticeCard,
  args: { onOk: fn(), className: "max-w-md" },
  decorators: [
    (Story) => (
      <div className="p-4">
        <Story />
      </div>
    ),
  ],
})

export const Default = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await expect(canvas.getByRole("region", { name: "How this shop uses your browser's storage" })).toBeVisible()
    await userEvent.click(canvas.getByRole("button", { name: "OK" }))
    await expect(args.onOk).toHaveBeenCalledOnce()
  },
})

/** OK closes it; the demo button brings it back, as in the gallery. */
export const ClosedAndShownAgain = meta.story({
  render: function Render(args) {
    const [done, setDone] = useState(false)
    if (done)
      return (
        <Button variant="quiet" size="sm" onClick={() => setDone(false)}>
          Show the notice again
        </Button>
      )
    return <NoticeCard {...args} onOk={() => setDone(true)} />
  },
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("button", { name: "OK" }))
    await expect(canvas.queryByRole("region")).toBeNull()
    await userEvent.click(canvas.getByRole("button", { name: "Show the notice again" }))
    await expect(canvas.getByRole("region", { name: "How this shop uses your browser's storage" })).toBeVisible()
  },
})
