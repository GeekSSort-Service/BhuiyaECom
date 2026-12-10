import preview from "../../../.storybook/preview"
import { banner, sampleImage } from "@/shop/testing/fixtures"
import { PromoBanner } from "./PromoBanner"

const promo = banner({ placement: "after_hero", title: "Cook something new", image: sampleImage("Cook something new", "#FFD97A", 800) })

const meta = preview.meta({
  title: "Home/PromoBanner",
  component: PromoBanner,
  parameters: { layout: "fullscreen" },
  args: { banner: promo },
})

export const WithLink = meta.story()
export const WithoutLink = meta.story({ args: { banner: { ...promo, link: null } } })
export const PhonePicture = meta.story({
  args: { banner: { ...promo, image_mobile: sampleImage("Cook something new (phone)", "#F4B63B", 800) } },
  globals: { viewport: { value: "phone", isRotated: false } },
  parameters: { viewport: { options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" } } } },
})
/** No banner, or one with no picture: nothing at all. */
export const NoBanner = meta.story({ args: { banner: null } })
export const NoPicture = meta.story({ args: { banner: { ...promo, image: "" } } })
