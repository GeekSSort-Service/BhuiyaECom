import preview from "../../../.storybook/preview"
import { expect, waitFor } from "storybook/test"
import { BackToTop } from "./BackToTop"

// Appears after the shopper is well down a long page (1200 px). The stories give it a tall page with the skip link's target.
const meta = preview.meta({
  title: "Shell/BackToTop",
  component: BackToTop,
  parameters: { layout: "fullscreen" },
  decorators: [
    (Story) => (
      <>
        <main id="content" className="h-[3000px] p-4">
          <h1 className="font-display text-xl font-extrabold">A long page</h1>
          <p className="text-muted">Scroll down: the button appears at the bottom end.</p>
        </main>
        <Story />
      </>
    ),
  ],
})

/** At the top of the page it is out of sight and inert, so it is not a hidden Tab stop. */
export const AtTheTop = meta.story({
  play: async ({ canvasElement }) => {
    window.scrollTo({ top: 0, behavior: "instant" })
    await expect(canvasElement.querySelector("button[aria-label='Back to top']")?.closest("[inert]")).not.toBeNull()
  },
})

/** Scrolled down: it shows. A press scrolls up and puts the focus on the page's start. */
export const ScrolledDown = meta.story({
  play: async ({ canvas, userEvent }) => {
    window.scrollTo({ top: 1500, behavior: "instant" })
    const button = await canvas.findByRole("button", { name: "Back to top" })
    await waitFor(() => expect(button.closest("[inert]")).toBeNull())
    await waitFor(() => expect(button).toBeVisible())
    await userEvent.click(button)
    await expect(document.getElementById("content")).toHaveFocus()
    await waitFor(() => expect(window.scrollY).toBeLessThan(10), { timeout: 3000 })
    window.scrollTo({ top: 0, behavior: "instant" })
  },
})
