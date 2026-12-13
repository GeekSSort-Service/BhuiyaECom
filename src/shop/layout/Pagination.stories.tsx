import preview from "../../../.storybook/preview"
import { expect } from "storybook/test"
import { Pagination } from "./Pagination"

const meta = preview.meta({
  title: "Layout/Pagination",
  component: Pagination,
  args: { page: 2, pages: 5, hrefFor: (n: number) => `#page-${n}` },
})

export const Middle = meta.story({
  play: async ({ canvas }) => {
    await expect(canvas.getByRole("navigation", { name: "Pages" })).toBeInTheDocument()
    await expect(canvas.getByRole("link", { name: "Previous page" })).toHaveAttribute("href", "#page-1")
    await expect(canvas.getByRole("link", { name: "Next page" })).toHaveAttribute("href", "#page-3")
  },
})
export const FirstPage = meta.story({
  args: { page: 1 },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("link", { name: "Previous page" })).not.toBeInTheDocument()
  },
})
export const LastPage = meta.story({
  args: { page: 5 },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("link", { name: "Next page" })).not.toBeInTheDocument()
  },
})
/** One page only: nothing to page through. */
export const SinglePage = meta.story({
  args: { page: 1, pages: 1 },
  play: async ({ canvas }) => {
    await expect(canvas.queryByRole("navigation")).not.toBeInTheDocument()
  },
})
