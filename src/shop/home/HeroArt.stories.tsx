import preview from "../../../.storybook/preview"
import { HeroArt } from "./HeroArt"

// Drawn for the hero's espresso-to-orange panel; decorative only (aria-hidden).
const meta = preview.meta({
  title: "Home/HeroArt",
  component: HeroArt,
  decorators: [
    (Story) => (
      <div className="w-[360px] p-6" style={{ background: "linear-gradient(135deg, #3A1F10, #C2520B)" }}>
        <Story />
      </div>
    ),
  ],
})

export const Default = meta.story()
