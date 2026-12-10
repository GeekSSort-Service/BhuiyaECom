import preview from "../../../.storybook/preview"
import { Arrow } from "./Arrow"

const meta = preview.meta({ title: "Home/Arrow", component: Arrow })

/** Decorative: the words beside it are the name. */
export const BesideALink = meta.story({
  render: () => (
    <a href="#products" className="inline-flex items-center gap-1 font-semibold text-[#7A5200] underline">
      Shop now
      <Arrow />
    </a>
  ),
})
