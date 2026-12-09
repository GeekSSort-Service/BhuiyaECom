import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { PaymentBadges } from "./FooterBadges"

// Made for the espresso footer (`night`): white chips with ink words.
const meta = preview.meta({
  title: "Shell/PaymentBadges",
  component: PaymentBadges,
  args: { methods: ["Cash on delivery", "Bank transfer"] },
  decorators: [
    (Story) => (
      <div className="flex flex-wrap items-center gap-6 bg-night p-5">
        <Story />
      </div>
    ),
  ],
})

export const Default = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("list", { name: "Ways to pay" })).toBeVisible()
    await expect(canvas.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Cash on delivery", "Bank transfer"])
  },
})

export const OneMethod = meta.story({ args: { methods: ["Cash on delivery"] } })

/** Nothing without data. */
export const Empty = meta.story({
  args: { methods: [] },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("list")).toBeNull()
  },
})
