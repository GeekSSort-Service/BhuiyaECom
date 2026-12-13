import { expect, fn, userEvent } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PromoCodeField } from "./PromoCodeField"

// A pretend shop: SAVE10 works, any other code is refused (as in the gallery).
const answer = async (code: string) => (code === "SAVE10" ? ({ ok: true } as const) : ({ ok: false, message: "That code is not valid. Check it and try again." } as const))

const meta = preview.meta({
  title: "Bag/PromoCodeField",
  component: PromoCodeField,
  args: { code: null, onApply: fn(answer), onRemove: fn(async () => {}) },
  decorators: [
    (Story) => (
      <div className="w-80">
        <Story />
      </div>
    ),
  ],
})

export const Ready = meta.story()

/** Apply with nothing typed asks for a code and sends nothing. */
export const EmptyTry = meta.story({
  play: async ({ canvas, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Apply" }))
    await expect(args.onApply).not.toHaveBeenCalled()
    const field = canvas.getByRole("textbox", { name: "Promo code" })
    await expect(field).toHaveAttribute("aria-invalid", "true")
    await expect(field).toHaveAccessibleDescription(/enter a promo code/i)
  },
})

/** The typed code goes out trimmed and in capitals. */
export const Typing = meta.story({
  play: async ({ canvas, args }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Promo code" }), " save10 {Enter}")
    await expect(args.onApply).toHaveBeenCalledWith("SAVE10")
  },
})

/** The shop's refusal shows next to the field. */
export const Refused = meta.story({
  play: async ({ canvas, args }) => {
    await userEvent.type(canvas.getByRole("textbox", { name: "Promo code" }), "nope")
    await userEvent.click(canvas.getByRole("button", { name: "Apply" }))
    await expect(args.onApply).toHaveBeenCalledWith("NOPE")
    await expect(await canvas.findByText("That code is not valid. Check it and try again.")).toBeInTheDocument()
    await expect(canvas.getByRole("textbox", { name: "Promo code" })).toHaveAttribute("aria-invalid", "true")
  },
})

export const Applied = meta.story({
  args: { code: "SAVE10" },
  play: async ({ canvas, args }) => {
    await expect(canvas.getByText("Code SAVE10 applied")).toBeInTheDocument()
    await expect(canvas.queryByRole("textbox")).not.toBeInTheDocument()
    await userEvent.click(canvas.getByRole("button", { name: "Remove code SAVE10" }))
    await expect(args.onRemove).toHaveBeenCalledOnce()
  },
})
