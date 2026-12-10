import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { pngPhoneRules } from "@/shop/checkout/phone"
import { trackedOrder } from "@/shop/testing/checkout"
import { TrackOrderForm } from "./TrackOrderForm"
import type { TrackResult } from "./types"

const answer = (result: TrackResult) => fn(async (): Promise<TrackResult> => result)
const typed = { orderNumber: "1042", phone: "7000 0000" }
const courier = { name: "Sample riders", trackingCode: "SR-1042", trackingUrl: null }

// onSubmit is a client-side callback standing in for the Server Action: nothing here calls the API.
const meta = preview.meta({
  title: "Order/TrackOrderForm",
  component: TrackOrderForm,
  args: { rules: pngPhoneRules, timeZone: "Pacific/Port_Moresby", onSubmit: answer({ kind: "notFound" }) },
  decorators: [(Story) => <div className="w-full max-w-3xl"><Story /></div>],
})

const search = async (
  canvas: { getByRole: (r: "textbox" | "button", o: { name: string | RegExp }) => HTMLElement },
  userEvent: { clear: (e: HTMLElement) => Promise<void>; type: (e: HTMLElement, t: string) => Promise<void>; click: (e: HTMLElement) => Promise<void> },
  number: string,
  phone: string,
) => {
  const order = canvas.getByRole("textbox", { name: /Order number/ })
  const mobile = canvas.getByRole("textbox", { name: /Mobile number/ })
  await userEvent.clear(order)
  await userEvent.clear(mobile)
  await userEvent.type(order, number)
  await userEvent.type(mobile, phone)
  await userEvent.click(canvas.getByRole("button", { name: "Track order" }))
}

/** The order number (number keypad, no autofill) and the mobile number. */
export const Idle = meta.story({
  play: async ({ canvas }) => {
    const order = canvas.getByRole("textbox", { name: /Order number/ })
    await expect(order).toHaveAttribute("inputmode", "numeric")
    await expect(order).toHaveAttribute("autocomplete", "off")
    await expect(canvas.getByRole("textbox", { name: /Mobile number/ })).toHaveAttribute("autocomplete", "tel-national")
  },
})

/** Nothing is searched with a missing number; the field is marked and takes the focus. */
export const SubmitEmpty = meta.story({
  play: async ({ canvas, userEvent, args }) => {
    await userEvent.click(canvas.getByRole("button", { name: "Track order" }))
    await expect(args.onSubmit).not.toHaveBeenCalled()
    const order = canvas.getByRole("textbox", { name: /Order number/ })
    await expect(order).toHaveAttribute("aria-invalid", "true")
    await expect(order).toHaveFocus()
  },
})

/** Sends what was typed; the found order's heading takes the focus, then its progress. */
export const SearchFound = meta.story({
  args: { onSubmit: answer({ kind: "found", order: trackedOrder({ courier }) }) },
  play: async ({ canvas, userEvent, args }) => {
    await search(canvas, userEvent, "#1042", "7000 0000")
    await expect(args.onSubmit).toHaveBeenCalledWith({ orderNumber: "#1042", phone: "7000 0000" })
    const heading = await canvas.findByRole("heading", { name: "Order #1042 for Mere, Port Moresby" })
    await expect(heading).toHaveFocus()
    await expect(canvas.getByRole("list", { name: "Order progress" })).toBeVisible()
  },
})

/** The same words for a wrong number and a wrong phone, and neither field is marked. */
export const SearchNotFound = meta.story({
  play: async ({ canvas, userEvent }) => {
    await search(canvas, userEvent, "1042", "7999 9999")
    const first = (await canvas.findByRole("alert")).textContent
    await search(canvas, userEvent, "9999", "7000 0000")
    await expect((await canvas.findByRole("alert")).textContent).toBe(first)
    await expect(first).toContain("We could not find that order")
    await expect(canvas.getByRole("textbox", { name: /Order number/ })).not.toHaveAttribute("aria-invalid")
    await expect(canvas.getByRole("textbox", { name: /Mobile number/ })).not.toHaveAttribute("aria-invalid")
  },
})

export const SearchRateLimited = meta.story({
  args: { onSubmit: answer({ kind: "rateLimited" }) },
  play: async ({ canvas, userEvent }) => {
    await search(canvas, userEvent, "1042", "7000 0000")
    await expect(await canvas.findByRole("alert")).toHaveTextContent("Too many tries. Please wait a few minutes and try again.")
  },
})

/** States as they are when the page starts from a result (a no-JavaScript round trip). */
export const Found = meta.story({ args: { defaults: typed, initialResult: { kind: "found", order: trackedOrder({ courier }) } } })
export const FoundCancelled = meta.story({ args: { defaults: typed, initialResult: { kind: "found", order: trackedOrder({ cancelled: true }) } } })
export const NotFound = meta.story({
  args: { defaults: typed, initialResult: { kind: "notFound" } },
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("alert")).toHaveTextContent("We could not find that order")
  },
})
export const TooManyTries = meta.story({ args: { defaults: typed, initialResult: { kind: "rateLimited" } } })

export const Phone = meta.story({ globals: { viewport: { value: "mobile2", isRotated: false } } })
export const PhoneFound = meta.story({
  args: { defaults: typed, initialResult: { kind: "found", order: trackedOrder({ courier }) } },
  globals: { viewport: { value: "mobile2", isRotated: false } },
})
