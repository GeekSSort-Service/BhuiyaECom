import preview from "../../../.storybook/preview"
import { BrandMark } from "./BrandMark"

const meta = preview.meta({
  title: "Layout/BrandMark",
  component: BrandMark,
})

/** Decorative (aria-hidden): the shop's name beside it is what a screen reader reads. */
export const Default = meta.story()
