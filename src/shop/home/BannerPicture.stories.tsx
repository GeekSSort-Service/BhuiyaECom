import preview from "../../../.storybook/preview"
import { banner, sampleImage } from "@/shop/testing/fixtures"
import { BannerPicture } from "./BannerPicture"

const meta = preview.meta({
  title: "Home/BannerPicture",
  component: BannerPicture,
  args: { banner: banner(), size: { width: 1500, height: 500, phoneWidth: 800, phoneHeight: 400 }, load: "lazy" },
  argTypes: { load: { control: "inline-radio", options: ["high", "hidden", "lazy"] } },
  decorators: [
    (Story) => (
      <div className="max-w-3xl">
        <Story />
      </div>
    ),
  ],
})

/** Below the fold: loads lazily. */
export const Lazy = meta.story()
/** The first slide, the page's main picture: loads at once, high priority. */
export const HighPriority = meta.story({ args: { load: "high" } })
/** Above the fold but out of sight (a later slide): lazy, low priority. */
export const HiddenSlide = meta.story({ args: { load: "hidden" } })
/** Narrow screens are offered the phone picture. */
export const WithPhonePicture = meta.story({ args: { banner: banner({ image_mobile: sampleImage("Phone", "#9CC8F0", 800) }) } })
