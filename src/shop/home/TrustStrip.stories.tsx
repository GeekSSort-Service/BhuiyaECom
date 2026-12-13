import preview from "../../../.storybook/preview"
import { TrustStrip, trustItems } from "./TrustStrip"

const meta = preview.meta({
  title: "Home/TrustStrip",
  component: TrustStrip,
  parameters: { layout: "fullscreen" },
  args: { items: trustItems() },
})

/** The shop's four promises, in a row. */
export const Default = meta.story()
/** Two by two on a phone. */
export const OnPhone = meta.story({
  globals: { viewport: { value: "phone", isRotated: false } },
  parameters: { viewport: { options: { phone: { name: "Phone 390", styles: { width: "390px", height: "844px" }, type: "mobile" } } } },
})
export const TwoItems = meta.story({ args: { items: trustItems().slice(0, 2) } })
/** No items: renders nothing at all. */
export const Empty = meta.story({ args: { items: [] } })
