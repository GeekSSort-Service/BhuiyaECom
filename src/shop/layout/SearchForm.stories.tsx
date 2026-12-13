import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { SearchForm } from "./SearchForm"

const meta = preview.meta({
  title: "Layout/SearchForm",
  component: SearchForm,
  decorators: [
    (Story) => (
      <div className="max-w-xl">
        <Story />
      </div>
    ),
  ],
})

/** A plain GET form to /search: it works without JavaScript. */
export const Empty = meta.story({
  play: async ({ canvas, userEvent }) => {
    const box = canvas.getByRole("searchbox", { name: "Search products" })
    await userEvent.type(box, "rice")
    await expect(box).toHaveValue("rice")
    await expect(canvas.getByRole("search")).toHaveAttribute("action", "/search")
  },
})
/** On the results page the box holds the words searched for. */
export const WithQuery = meta.story({ args: { defaultValue: "basmati rice" } })
