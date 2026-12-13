import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { CookieNotice, NOTICE_KEY } from "./CookieNotice"

// Shows once per browser: every story sets the "seen" mark itself (never relies on leftovers) and cleans up after.
const seen = (value: boolean) => () => {
  if (value) localStorage.setItem(NOTICE_KEY, "1")
  else localStorage.removeItem(NOTICE_KEY)
  return () => localStorage.removeItem(NOTICE_KEY)
}

const meta = preview.meta({
  title: "Shell/CookieNotice",
  component: CookieNotice,
  parameters: { layout: "fullscreen" },
  beforeEach: seen(false),
  decorators: [
    (Story) => (
      <div className="min-h-64">
        <Story />
      </div>
    ),
  ],
})

/** A first visit: one OK, nothing to accept or refuse. */
export const FirstVisit = meta.story({
  globals: { viewport: { value: "desktop", isRotated: false } },
  play: async ({ canvas }) => {
    const notice = await canvas.findByRole("region", { name: "How this shop uses your browser's storage" })
    await expect(notice).toHaveTextContent(/no tracking or advertising cookies/i)
    await expect(canvas.getAllByRole("button")).toHaveLength(1)
  },
})

export const FirstVisitOnPhone = meta.story({
  globals: { viewport: { value: "mobile2", isRotated: false } },
  play: async ({ canvas }) => {
    await expect(await canvas.findByRole("button", { name: "OK" })).toBeVisible()
  },
})

/** OK closes it and remembers that on this device. */
export const AcceptedWithOk = meta.story({
  play: async ({ canvas, canvasElement, userEvent }) => {
    await userEvent.click(await canvas.findByRole("button", { name: "OK" }))
    await expect(canvas.queryByRole("region")).toBeNull()
    await expect(localStorage.getItem(NOTICE_KEY)).toBe("1")
    await expect(canvasElement.querySelector("section")).toBeNull()
  },
})

/** A returning shopper has already seen it: nothing is shown. */
export const AlreadySeen = meta.story({
  beforeEach: seen(true),
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("region")).toBeNull()
  },
})
