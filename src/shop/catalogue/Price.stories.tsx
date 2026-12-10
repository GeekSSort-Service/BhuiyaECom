import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { Price } from "./Price"

const meta = preview.meta({
  title: "Catalogue/Price",
  component: Price,
  args: { minor: 1250, currencyCode: "pgk" },
})

export const Plain = meta.story()
/** The old price is struck out for the eye and named ("Was ...") for a screen reader. */
export const OnSale = meta.story({
  args: { minor: 1000, wasMinor: 1500 },
  play: async ({ canvas }) => {
    await expect(canvas.getByText(/^Was /)).toBeInTheDocument()
  },
})
export const FromPrice = meta.story({ args: { minor: 990, from: true } })
export const WithUnit = meta.story({ args: { minor: 250, unit: "per 100 g" } })
export const OnSaleWithUnit = meta.story({ args: { minor: 1800, wasMinor: 2200, unit: "per kg" } })
